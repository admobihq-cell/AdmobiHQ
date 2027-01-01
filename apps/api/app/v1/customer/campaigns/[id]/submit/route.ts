import type { Prisma } from "@prisma/client"
import { NextResponse } from "next/server"

import { AccountRestrictedError, restrictedResponse, restrictionNow } from "@/lib/access/restrictions"
import { jsonError, parseId, requireCustomerPermissionAccess } from "@/lib/api-utils"
import { toCampaignDto } from "@/lib/campaigns/campaign-dto"
import {
  attachedVideoTooLong,
  EDITABLE_STATUSES,
  getOwnedCampaign,
  isReadyToSubmit,
  missingCampaignCreatives,
  missingCampaignFields,
} from "@/lib/campaigns/campaign-store"
import { announceCampaignSubmitted, markCampaignSubmitted } from "@/lib/campaigns/submit-campaign"
import { pausedResponse } from "@/lib/pauses"
import { availableKes, dueNowKes, flightEnded, lockOrg, unspentBudgetKes } from "@/lib/payments/funding"
import { fundAndBook } from "@/lib/payments/settle-payment"
import { prisma } from "@/lib/prisma"
import { bookSlots, lockCampaign, refusalMessage, type SlotRefusal } from "@/lib/slots/slot-store"

const CHANGED = "The campaign changed while you were submitting it. Refresh and try again."

type Params = { params: Promise<{ id: string }> }

export async function POST(_req: Request, { params }: Params) {
  const auth = await requireCustomerPermissionAccess("campaigns:submit")
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)

  const campaign = await getOwnedCampaign(auth.access.orgId, id)
  if (!campaign) return jsonError("Not found", 404)
  if (!EDITABLE_STATUSES.has(campaign.status)) {
    return jsonError(`Campaign can't be submitted while status is "${campaign.status}"`, 409)
  }

  const missingFields = missingCampaignFields(campaign)
  const missingCreatives = missingCampaignCreatives(
    campaign.format,
    campaign.creatives.map((creative) => creative.media_asset),
  )
  if (missingFields.length > 0 || missingCreatives.length > 0) {
    return jsonError("Campaign is incomplete", 400, { missingFields, missingCreatives })
  }
  const tooLong = attachedVideoTooLong(campaign)
  if (tooLong) return jsonError(tooLong, 400)
  if (flightEnded(campaign)) {
    return jsonError("This campaign's dates have already passed. Pick new dates to submit it.", 400)
  }

  // One already paid for can still be resubmitted.
  if (!campaign.funded_at) {
    const paused = await pausedResponse("bookings")
    if (paused) return paused
  }

  // Pay at submission (spec §5.1): an unfunded campaign is funded from the
  // balance and submitted in one transaction, or refused with what's due.
  // An already-funded one (a resubmit after changes) only books its space again:
  // its dates, areas and times may have changed.
  const noSpace = ({ reason, maxBudgetKes }: SlotRefusal) =>
    jsonError(refusalMessage({ reason, maxBudgetKes }), reason === "no_space" ? 409 : 400, {
      slots: { reason, maxBudgetKes },
    })
  // Read under the organization's lock, which a suspension takes too: whichever comes first is seen by the other.
  const suspension = async (tx: Prisma.TransactionClient) => {
    await lockOrg(tx, auth.access.orgId)
    return restrictionNow("org", auth.access.orgId, tx)
  }
  let updated
  if (campaign.funded_at) {
    const booked = await prisma.$transaction(
      async (tx) => {
        const restriction = await suspension(tx)
        if (restriction) return { restriction }
        // Re-checked under the lock: a teammate may have withdrawn it (hold released) meanwhile.
        const current = await lockCampaign(tx, id)
        if (!current.funded_at || !EDITABLE_STATUSES.has(current.status) || !(await isReadyToSubmit(tx, current))) return { changed: true as const }
        const refusal = await bookSlots(tx, current, { share: true })
        return refusal ? { refusal } : { campaign: await markCampaignSubmitted(tx, id) }
      },
      { maxWait: 10_000, timeout: 20_000 },
    )
    if (booked.restriction) return restrictedResponse(new AccountRestrictedError(booked.restriction))
    if (booked.changed) return jsonError(CHANGED, 409)
    if (booked.refusal) return noSpace(booked.refusal)
    updated = booked.campaign
  } else {
    const funded = await prisma.$transaction(
      async (tx) => {
        const restriction = await suspension(tx)
        if (restriction) return { restriction }
        const result = await fundAndBook(tx, campaign)
        if (!result.ok && "maxBudgetKes" in result) return { refusal: result }
        if (!result.ok && result.reason !== "unfunded") return { changed: true as const }
        if (!result.ok) {
          const available = await availableKes(tx, auth.access.orgId)
          // owedKes: a negative balance is part of what's due, so the client can say why.
          const neededKes = await unspentBudgetKes(id, Number(campaign.budget_kes ?? 0), tx)
          return { dueKes: dueNowKes(neededKes, available), owedKes: Math.max(0, -available) }
        }
        return { campaign: await markCampaignSubmitted(tx, id) }
      },
      { maxWait: 10_000, timeout: 20_000 },
    )
    if (funded.restriction) return restrictedResponse(new AccountRestrictedError(funded.restriction))
    if (funded.changed) return jsonError(CHANGED, 409)
    if (funded.refusal) return noSpace(funded.refusal)
    if (!funded.campaign) {
      return NextResponse.json(
        { error: "Payment required", dueKes: funded.dueKes, owedKes: funded.owedKes },
        { status: 402 },
      )
    }
    updated = funded.campaign
  }

  await announceCampaignSubmitted(updated, { userId: auth.access.userId })

  return NextResponse.json(toCampaignDto(updated))
}
