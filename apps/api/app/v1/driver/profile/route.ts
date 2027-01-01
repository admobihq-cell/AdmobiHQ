import { NextResponse } from "next/server"

import { driverProfileUpdateSchema } from "@workspace/ops-contracts"

import { jsonError, parseJsonBody, requireDriverAccess } from "@/lib/api-utils"
import { EDITABLE_STATUSES, PAYOUT_FIELDS, PROFILE_LOCKED, getOrCreateDriverProfile, whileProfileEditable } from "@/lib/driver/driver-profile-store"
import { toDriverProfileDto } from "@/lib/driver/driver-profile-dto"
import { notifyPayoutDetailsChanged } from "@/lib/payments/money-notify"

export async function GET() {
  const auth = await requireDriverAccess({ allow: "restricted" })
  if (auth.error) return auth.error

  const profile = await getOrCreateDriverProfile(auth.access.userId)
  return NextResponse.json(toDriverProfileDto(profile))
}

export async function PATCH(req: Request) {
  const auth = await requireDriverAccess()
  if (auth.error) return auth.error

  const parsed = await parseJsonBody(req, driverProfileUpdateSchema)
  if ("error" in parsed) return parsed.error

  const existing = await getOrCreateDriverProfile(auth.access.userId)
  if (!EDITABLE_STATUSES.has(existing.status)) {
    return jsonError(
      `Profile can't be edited while status is "${existing.status}"`,
      409,
    )
  }

  // A new bank typed by hand must not keep the old bank's code: payouts go by the code.
  const data = { ...parsed.data } as Omit<typeof parsed.data, "payout_bank_code"> & { payout_bank_code?: string | null }
  if (data.payout_bank_name !== undefined && data.payout_bank_name !== existing.payout_bank_name && !data.payout_bank_code) {
    data.payout_bank_code = null
  }

  // A changed number or account redirects money: drop the cached Paystack
  // recipient so the next payout creates a fresh one, and tell the driver (D3).
  const payoutChanged = PAYOUT_FIELDS.some(
    (field) => data[field] !== undefined && data[field] !== existing[field],
  )

  const updated = await whileProfileEditable(existing.id, (tx) =>
    tx.driverProfile.update({
      where: { id: existing.id },
      data: { ...data, ...(payoutChanged ? { paystack_recipient_code: null } : {}) },
      include: { documents: { orderBy: { created_at: "asc" } } },
    }),
  )
  if (!updated) return jsonError(PROFILE_LOCKED, 409)

  if (payoutChanged) await notifyPayoutDetailsChanged(auth.access.userId)

  return NextResponse.json(toDriverProfileDto(updated))
}
