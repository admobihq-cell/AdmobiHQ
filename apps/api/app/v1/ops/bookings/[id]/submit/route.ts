import { auditFromOpsUser } from "@/lib/audit"
import { jsonError, parseId, requireOpsPermissionAccess } from "@/lib/api-utils"
import { announceFunded, bookingErrorResponse, opsBookingResponse } from "@/lib/bookings/booking-http"
import { loadOpsBooking } from "@/lib/bookings/booking-links"
import { submitBooking } from "@/lib/bookings/booking-store"

type Params = { params: Promise<{ id: string }> }

/** Send a booking to review for the customer. Unpaid ones are paid from the customer's balance, or refused. */
export async function POST(_req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)
  const before = await loadOpsBooking(id)
  if (!before) return jsonError("Not found", 404)

  let result
  try {
    result = await submitBooking(id)
  } catch (error) {
    return bookingErrorResponse(error)
  }
  await auditFromOpsUser(auth.access, {
    action: "update",
    entity_type: "campaign",
    entity_id: id,
    org_id: before.org_id,
    summary: `Campaign #${id} "${before.name}" ${result.submitted ? "sent to review" : "paid from balance"} by ops`,
  })
  await announceFunded(id, result, !before.funded_at)
  return opsBookingResponse(id)
}
