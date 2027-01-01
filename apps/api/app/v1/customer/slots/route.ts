import { NextResponse } from "next/server"

import {
  DAYPARTS,
  MAX_FLIGHT_DAYS,
  bookableMarkets,
  flightDaysBetween,
  type SlotAvailabilityDto,
} from "@workspace/ops-contracts"

import { jsonError, parseId, requireCustomerPermissionAccess } from "@/lib/api-utils"
import { getOwnedCampaign } from "@/lib/campaigns/campaign-store"
import { prisma } from "@/lib/prisma"
import { campaignSpend, loadCells } from "@/lib/slots/slot-store"

export const dynamic = "force-dynamic"

const DAY = /^\d{4}-\d{2}-\d{2}$/

/**
 * Free space per area, day and time of day: `?market=CBD, Karen&from=&to=&campaignId=`.
 * Counts only, never who holds the rest. `campaignId` leaves out the caller's own hold, so a draft
 * with an open checkout doesn't look full to its owner. Display-grade: booking checks again.
 */
export async function GET(req: Request) {
  const auth = await requireCustomerPermissionAccess("campaigns:read", { allow: "suspended_org" })
  if (auth.error) return auth.error

  const query = new URL(req.url).searchParams
  const markets = bookableMarkets(query.get("market"))
  const from = query.get("from") ?? ""
  const to = query.get("to") ?? ""
  if (markets.length === 0) return jsonError("Pick at least one area", 400)
  const days = DAY.test(from) && DAY.test(to) ? flightDaysBetween(from, to) : 0
  if (days === 0) return jsonError("Pick a valid start and end date", 400)
  if (days > MAX_FLIGHT_DAYS) return jsonError(`Pick ${MAX_FLIGHT_DAYS} days or fewer`, 400)

  const rawId = query.get("campaignId")
  const campaignId = rawId ? parseId(rawId) : null
  const own = campaignId ? await getOwnedCampaign(auth.access.orgId, campaignId) : null
  if (rawId && !own) return jsonError("Not found", 404)

  const cells = await loadCells(prisma, { markets, dayparts: DAYPARTS, from, to, exceptCampaignId: own?.id })
  // What the campaign has been charged, so the preview books only the rest of its budget.
  const spent = own ? await campaignSpend(prisma, own.id) : { kes: 0, days: [] }
  return NextResponse.json({ cells, spent } satisfies SlotAvailabilityDto)
}
