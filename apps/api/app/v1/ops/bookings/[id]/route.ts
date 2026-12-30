import { bookingUpdateSchema } from "@workspace/ops-contracts"

import { auditFromOpsUser } from "@/lib/audit"
import { jsonError, parseId, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { bookingChanged, bookingErrorResponse, opsBookingResponse } from "@/lib/bookings/booking-http"
import { loadOpsBooking, mintBookingLink } from "@/lib/bookings/booking-links"
import { emailBookingLink } from "@/lib/bookings/booking-notify"
import { updateBooking } from "@/lib/bookings/booking-store"

type Params = { params: Promise<{ id: string }> }

export async function GET(_req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)
  return opsBookingResponse(id)
}

/** Change the campaign, the contact, or restart the hold. A corrected email gets a new link and kills the old ones. */
export async function PATCH(req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)
  const parsed = await parseJsonBody(req, bookingUpdateSchema)
  if ("error" in parsed) return parsed.error

  let result
  try {
    result = await updateBooking(id, parsed.data)
  } catch (error) {
    return bookingErrorResponse(error)
  }
  const { campaign, emailChanged } = result
  const changed = [parsed.data.brief && "details", parsed.data.contact && "contact", parsed.data.holdDays && "hold"].filter(Boolean)
  await auditFromOpsUser(auth.access, {
    action: "update",
    entity_type: "campaign",
    entity_id: id,
    org_id: campaign.org_id,
    summary: `Campaign #${id} "${campaign.name}" booking changed (${changed.join(", ") || "nothing"})`,
  })
  await bookingChanged(id, auth.access)
  if (emailChanged && campaign.contact_email && campaign.status !== "cancelled") {
    const booking = await loadOpsBooking(id)
    await emailBookingLink(campaign, booking?.org?.name ?? "", await mintBookingLink(id))
  }
  return opsBookingResponse(id)
}
