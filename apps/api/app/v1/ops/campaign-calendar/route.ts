import { NextResponse } from "next/server"

import {
  CAMPAIGN_MARKETS,
  DAYPARTS,
  capacityUnits,
  daysInRange,
  flightDaysBetween,
  nairobiDay,
  orgDisplayName,
  toDayIso,
  type AreaFillCell,
  type OpsCampaignCalendarDto,
} from "@workspace/ops-contracts"

import { jsonError, requireOpsPermissionAccess } from "@/lib/api-utils"
import { prisma } from "@/lib/prisma"
import { ACTIVE_BOOKING_SQL } from "@/lib/slots/slot-store"

export const dynamic = "force-dynamic"

const DAY = /^\d{4}-\d{2}-\d{2}$/
/** Six weeks: the most a month view shows. */
const MAX_DAYS = 42

/** Every campaign whose dates touch the window, and how full each area is on each day. */
export async function GET(req: Request) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const query = new URL(req.url).searchParams
  const from = query.get("from") ?? ""
  const to = query.get("to") ?? ""
  const days = DAY.test(from) && DAY.test(to) ? flightDaysBetween(from, to) : 0
  if (days === 0 || days > MAX_DAYS) return jsonError(`Pick a range of 1 to ${MAX_DAYS} days`, 400)

  const start = new Date(`${from}T00:00:00Z`)
  const end = new Date(`${to}T00:00:00Z`)
  const today = nairobiDay(new Date())
  const org = { select: { name: true, deleted_at: true } }
  const [campaigns, unbooked, capacity, holders] = await Promise.all([
    prisma.campaign.findMany({
      where: { status: { not: "draft" }, starts_on: { not: null, lte: end }, ends_on: { not: null, gte: start } },
      orderBy: [{ starts_on: "asc" }, { id: "asc" }],
      include: { org },
    }),
    // Whatever month is on screen: these make every area look emptier than it is.
    prisma.campaign.findMany({
      where: {
        status: "approved",
        format: { not: "delivery_bike" },
        starts_on: { not: null },
        ends_on: { gte: new Date(`${today}T00:00:00Z`) },
        slotBookings: { none: {} },
      },
      orderBy: [{ starts_on: "asc" }, { id: "asc" }],
      include: { org },
    }),
    prisma.areaCapacity.findMany(),
    prisma.$queryRaw<
      { market: string; day: string; daypart: string; plays: number; units: number; id: number; name: string; org: string | null; deleted: Date | null; held: boolean }[]
    >`
      SELECT b.market, b.day::text AS day, b.daypart, b.plays, b.units, c.id, c.name,
             o.name AS org, o.deleted_at AS deleted, (c.funded_at IS NULL AND c.status <> 'approved') AS held
      FROM slot_bookings b JOIN campaigns c ON c.id = b.campaign_id LEFT JOIN advertiser_orgs o ON o.id = c.org_id
      WHERE b.day BETWEEN ${from}::date AND ${to}::date AND ${ACTIVE_BOOKING_SQL}
      ORDER BY b.units DESC, c.id`,
  ])

  const hours = new Map(capacity.map((r) => [`${r.market}|${r.daypart}`, Number(r.screen_hours)]))
  const byCell = new Map<string, AreaFillCell["holders"]>()
  for (const h of holders) {
    const key = `${h.market}|${h.day}|${h.daypart}`
    const orgName = h.org ? orgDisplayName({ name: h.org, deleted_at: h.deleted }) : null
    const entry = { campaignId: h.id, campaignName: h.name, orgName, plays: h.plays, units: h.units, held: h.held }
    byCell.set(key, [...(byCell.get(key) ?? []), entry])
  }

  const toRow = (c: (typeof campaigns)[number]) => ({
    id: c.id,
    name: c.name,
    org_name: orgDisplayName(c.org),
    market: c.market,
    format: c.format,
    status: c.status,
    starts_on: toDayIso(c.starts_on!),
    ends_on: toDayIso(c.ends_on!),
    // Plays on a rejected or withdrawn campaign are an old hold, not a booking (see bookingRows).
    plays: c.status === "approved" || c.funded_at ? (c.plays_booked ?? 0) : 0,
  })
  const body: OpsCampaignCalendarDto = {
    from,
    to,
    campaigns: campaigns.map(toRow),
    unbooked: unbooked.map(toRow),
    fill: daysInRange(from, to).flatMap((day) =>
      CAMPAIGN_MARKETS.flatMap((market) =>
        DAYPARTS.map((daypart) => {
          const h = hours.get(`${market}|${daypart}`)
          const cellHolders = byCell.get(`${market}|${day}|${daypart}`) ?? []
          return {
            market,
            day,
            daypart,
            capacityUnits: h == null ? null : capacityUnits(h),
            usedUnits: cellHolders.reduce((sum, x) => sum + x.units, 0),
            holders: cellHolders,
          }
        }),
      ),
    ),
  }
  return NextResponse.json(body)
}
