import { NextResponse } from "next/server"

import { auditPublic } from "@/lib/audit"
import { jsonError, parseId } from "@/lib/api-utils"
import { bookingChanged } from "@/lib/bookings/booking-http"
import { LINK_UPLOADER, linkCanEdit } from "@/lib/bookings/booking-store"
import { openBooking } from "@/lib/bookings/public-booking"
import { CAMPAIGN_LOCKED, whileEditable } from "@/lib/campaigns/campaign-store"

type Params = { params: Promise<{ token: string; creativeId: string }> }

/** Remove a file the customer added from a link. Files ops added stay. */
export async function DELETE(req: Request, { params }: Params) {
  const opened = await openBooking(req, params, { bucket: "booking-creative-delete", limit: 30, windowSeconds: 3600 })
  if (opened.error) return opened.error
  const { booking } = opened
  const creativeId = parseId((await params).creativeId)
  const file = booking.creatives.find((c) => c.id === creativeId)
  if (!file || file.media_asset.uploaded_by_label !== LINK_UPLOADER) return jsonError("Not found", 404)
  if (!linkCanEdit(booking)) return jsonError(CAMPAIGN_LOCKED, 409)

  const removed = await whileEditable(booking.id, (tx) => tx.campaignCreative.deleteMany({ where: { id: file.id, campaign_id: booking.id } }))
  if (!removed) return jsonError(CAMPAIGN_LOCKED, 409)
  await auditPublic({
    app: "api",
    action: "delete",
    entity_type: "campaign_creative",
    entity_id: file.id,
    org_id: booking.org_id,
    summary: `Campaign #${booking.id} creative removed from the booking link`,
  })
  await bookingChanged(booking.id)
  return NextResponse.json({ success: true })
}
