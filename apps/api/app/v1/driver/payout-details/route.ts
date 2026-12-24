import { NextResponse } from "next/server"

import { driverPayoutDetailsSchema, payoutDestinationLabel } from "@workspace/ops-contracts"

import { auditFromDriverUser } from "@/lib/audit"
import { jsonError, parseJsonBody, requireDriverAccess } from "@/lib/api-utils"
import { toDriverProfileDto } from "@/lib/driver/driver-profile-dto"
import { PAYOUT_FIELDS, getOrCreateDriverProfile } from "@/lib/driver/driver-profile-store"
import { cachedKesBanks } from "@/lib/payments/kes-banks"
import { notifyPayoutDetailsChanged } from "@/lib/payments/money-notify"
import { prisma } from "@/lib/prisma"
import { requireRecentVerification } from "@/lib/privacy/recent-verification"
import { checkRateLimit } from "@/lib/rate-limit"

/**
 * An approved driver changes where their payouts go. Nobody reviews it, so a session alone isn't
 * enough: they confirm it's them first. Payouts saved but not sent yet go to the new place.
 * Everyone else edits payout details through PATCH /v1/driver/profile, as part of their application.
 */
export async function PATCH(req: Request) {
  const auth = await requireDriverAccess()
  if (auth.error) return auth.error
  const { userId } = auth.access

  const unverified = await requireRecentVerification("driver")
  if (unverified) return unverified

  const limited = await checkRateLimit(req, "driver-payout-details", { limit: 5, windowSeconds: 600, identifier: userId })
  if (limited) return limited

  const parsed = await parseJsonBody(req, driverPayoutDetailsSchema)
  if ("error" in parsed) return parsed.error

  const existing = await getOrCreateDriverProfile(userId)
  if (existing.status !== "approved") {
    return jsonError("Change your payout details in your application until you're approved.", 409)
  }

  // Every payout field is written each time, so nothing of the old destination is left behind.
  const next = {
    payout_method: parsed.data.payout_method as string,
    payout_mpesa_msisdn: null as string | null,
    payout_bank_name: null as string | null,
    payout_bank_account: null as string | null,
    payout_bank_code: null as string | null,
  }
  if (parsed.data.payout_method === "mpesa") {
    next.payout_mpesa_msisdn = parsed.data.payout_mpesa_msisdn
  } else {
    const { payout_bank_code: code, payout_bank_account: account } = parsed.data
    const banks = await cachedKesBanks().catch((error: unknown) => {
      console.error("[driver/payout-details]", error)
      return null
    })
    if (!banks) return jsonError("We couldn't check your bank just now. Try again in a few minutes.", 502)
    const bank = banks.find((b) => b.code === code)
    if (!bank) return jsonError("Pick your bank from the list.", 400)
    Object.assign(next, { payout_bank_name: bank.name, payout_bank_account: account, payout_bank_code: bank.code })
  }

  if (PAYOUT_FIELDS.every((field) => next[field] === existing[field])) {
    return NextResponse.json(toDriverProfileDto(existing))
  }

  // Still approved at the moment of writing; the cached recipient points at the old destination.
  const { count } = await prisma.driverProfile.updateMany({
    where: { id: existing.id, status: "approved" },
    data: { ...next, paystack_recipient_code: null },
  })
  if (!count) return jsonError("Your account changed while you were editing. Refresh and try again.", 409)

  await Promise.all([
    auditFromDriverUser(userId, {
      action: "payout_change",
      entity_type: "driver_profile",
      entity_id: existing.id,
      summary: `Changed their payout details from ${payoutDestinationLabel(existing) ?? "nothing"} to ${payoutDestinationLabel(next)}`,
    }),
    notifyPayoutDetailsChanged(userId),
  ])

  return NextResponse.json(toDriverProfileDto({ ...existing, ...next }))
}
