import { formatKes } from "@workspace/ops-contracts"

import { auditFromOpsUser } from "@/lib/audit"
import { jsonError, parseId, requireOpsPermissionAccess } from "@/lib/api-utils"
import { bookingChanged, bookingErrorResponse, opsBookingResponse } from "@/lib/bookings/booking-http"
import { tellBookingContact } from "@/lib/bookings/booking-notify"
import { cancelBooking } from "@/lib/bookings/booking-store"

type Params = { params: Promise<{ id: string }> }

/** Frees the space and stops the links. Money already paid stays as the customer's credit. */
export async function POST(_req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)

  let result
  try {
    result = await cancelBooking(id)
  } catch (error) {
    return bookingErrorResponse(error)
  }
  const { campaign, releasedKes } = result
  await auditFromOpsUser(auth.access, {
    action: "update",
    entity_type: "campaign",
    entity_id: id,
    org_id: campaign.org_id,
    summary: `Campaign #${id} "${campaign.name}" booking cancelled`,
  })
  await bookingChanged(id, auth.access)
  await tellBookingContact(campaign, {
    title: "Your booking was cancelled",
    body:
      releasedKes > 0
        ? `${campaign.name} won't run. The ${formatKes(releasedKes)} you paid is in your balance. Reply to this email to use it for another campaign or have it refunded.`
        : `${campaign.name} won't run and nothing was charged. Reply to this email if you'd like to book again.`,
  })
  return opsBookingResponse(id)
}
