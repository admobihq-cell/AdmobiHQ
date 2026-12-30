import { NextResponse } from "next/server"

import { auditFromOpsUser } from "@/lib/audit"
import { jsonError, parseId, requireOpsPermissionAccess } from "@/lib/api-utils"
import { bookingChanged } from "@/lib/bookings/booking-http"
import { loadOpsBooking } from "@/lib/bookings/booking-links"
import { CAMPAIGN_LOCKED, whileEditable } from "@/lib/campaigns/campaign-store"

type Params = { params: Promise<{ id: string; creativeId: string }> }

/** Take a file off the booking. It stays in the customer's media library. */
export async function DELETE(_req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const raw = await params
  const id = parseId(raw.id)
  const creativeId = parseId(raw.creativeId)
  if (!id || !creativeId) return jsonError("Invalid id", 400)
  const booking = await loadOpsBooking(id)
  if (!booking?.creatives.some((c) => c.id === creativeId)) return jsonError("Not found", 404)

  const removed = await whileEditable(id, (tx) => tx.campaignCreative.deleteMany({ where: { id: creativeId, campaign_id: id } }))
  if (!removed) return jsonError(CAMPAIGN_LOCKED, 409)
  await auditFromOpsUser(auth.access, {
    action: "delete",
    entity_type: "campaign_creative",
    entity_id: creativeId,
    org_id: booking.org_id,
    summary: `Campaign #${id} creative removed`,
  })
  await bookingChanged(id, auth.access)
  return NextResponse.json({ success: true })
}
