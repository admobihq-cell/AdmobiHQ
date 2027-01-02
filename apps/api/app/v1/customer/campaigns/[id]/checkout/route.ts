import { NextResponse } from "next/server"

import { AccountRestrictedError, restrictedResponse, restrictionNow } from "@/lib/access/restrictions"
import { jsonError, parseId, requireCustomerPermissionAccess } from "@/lib/api-utils"
import {
  attachedVideoTooLong,
  EDITABLE_STATUSES,
  getOwnedCampaign,
  missingCampaignCreatives,
  missingCampaignFields,
} from "@/lib/campaigns/campaign-store"
import { availableKes, dueNowKes, flightEnded, unspentBudgetKes } from "@/lib/payments/funding"
import { payerEmail, startCheckout } from "@/lib/payments/start-checkout"
import { prisma } from "@/lib/prisma"
import { pausedResponse } from "@/lib/pauses"
import { checkoutCallback } from "@/lib/payments/app-return"
import { checkoutErrorResponse } from "@/lib/payments/checkout-errors"
import { holdSlots, refusalMessage, releaseHold } from "@/lib/slots/slot-store"

type Params = { params: Promise<{ id: string }> }

/** Pay what the balance doesn't cover, then the webhook funds and submits (spec §5.1). */
export async function POST(req: Request, { params }: Params) {
  const auth = await requireCustomerPermissionAccess("campaigns:submit")
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)

  const campaign = await getOwnedCampaign(auth.access.orgId, id)
  if (!campaign) return jsonError("Not found", 404)
  if (!EDITABLE_STATUSES.has(campaign.status)) {
    return jsonError(`Campaign can't be paid for while status is "${campaign.status}"`, 409)
  }
  if (campaign.funded_at) return jsonError("Campaign is already funded", 409)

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

  // Before holdSlots: a failed checkout releases the hold, and an earlier payment page may still be open.
  const paused = await pausedResponse("bookings", "payments")
  if (paused) return paused
  // The guard's answer can be a minute old, and this has to come before holdSlots for the same reason.
  const suspended = await restrictionNow("org", auth.access.orgId)
  if (suspended) return restrictedResponse(new AccountRestrictedError(suspended))

  // Display-grade read; settlePayment re-checks under the org lock.
  const available = await prisma.$transaction((tx) => availableKes(tx, auth.access.orgId))
  const dueKes = dueNowKes(await unspentBudgetKes(id, Number(campaign.budget_kes ?? 0)), available)
  if (dueKes === 0) {
    return NextResponse.json({ error: "Your balance already covers this campaign", dueKes: 0 }, { status: 409 })
  }

  const email = await payerEmail(auth.access.userId, auth.access.orgId)
  if (!email) return jsonError("Add an email address to your account before paying", 400)

  // Keep the space while they pay. settlePayment books it for good, checking again.
  const refusal = await holdSlots(id)
  if (refusal) {
    return jsonError(refusalMessage(refusal), refusal.reason === "no_space" ? 409 : 400, { slots: refusal })
  }

  try {
    return NextResponse.json(
      await startCheckout({ orgId: auth.access.orgId, campaignId: id, amountKes: dueKes, userId: auth.access.userId, email, callbackUrl: checkoutCallback(req) }),
    )
  } catch (error) {
    await releaseHold(id)
    return checkoutErrorResponse(error)
  }
}
