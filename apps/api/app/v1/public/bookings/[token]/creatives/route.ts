import { NextResponse } from "next/server"

import { auditPublic } from "@/lib/audit"
import { jsonError } from "@/lib/api-utils"
import { bookingChanged } from "@/lib/bookings/booking-http"
import { alertOpsBooking } from "@/lib/bookings/booking-notify"
import { LINK_UPLOADER, linkCanEdit } from "@/lib/bookings/booking-store"
import { openBooking } from "@/lib/bookings/public-booking"
import { attachDirectUpload, fullBeforeUpload, isDirectUpload } from "@/lib/campaigns/attach-creative"
import { LINK_VIDEO_ADVICE } from "@/lib/campaigns/campaign-store"

type Params = { params: Promise<{ token: string }> }

/** Add an uploaded file to the booking. Same size and type rules as the advertiser app. */
export async function POST(req: Request, { params }: Params) {
  const opened = await openBooking(req, params, { bucket: "booking-creative", limit: 30, windowSeconds: 3600 })
  if (opened.error) return opened.error
  const { booking } = opened
  const body: unknown = await req.json().catch(() => null)
  if (!linkCanEdit(booking) && !isDirectUpload(body)) return jsonError("Artwork can't change now. Contact us if something is wrong.", 409)
  const full = fullBeforeUpload(booking, body)
  if (full) return full

  const response = await attachDirectUpload(body, booking, {
    orgId: booking.org_id,
    userId: null,
    label: LINK_UPLOADER,
    videoAdvice: LINK_VIDEO_ADVICE,
    audit: (event) => auditPublic({ ...event, app: "api", org_id: booking.org_id }),
  })
  if (!response.ok) return response
  await bookingChanged(booking.id)
  await alertOpsBooking(booking.id, `Artwork added: ${booking.name}`, `${booking.org?.name ?? "The customer"} uploaded a file from their booking link.`)
  const { warning } = (await response.json()) as { warning: string | null }
  return NextResponse.json({ warning }, { status: 201 })
}
