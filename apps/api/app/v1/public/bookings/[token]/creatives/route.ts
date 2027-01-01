import { NextResponse } from "next/server"

import { auditPublic } from "@/lib/audit"
import { jsonError } from "@/lib/api-utils"
import { bookingChanged } from "@/lib/bookings/booking-http"
import { alertOpsBooking } from "@/lib/bookings/booking-notify"
import { LINK_UPLOADER, linkCanEdit } from "@/lib/bookings/booking-store"
import { openBooking } from "@/lib/bookings/public-booking"
import { attachDirectUpload } from "@/lib/campaigns/attach-creative"
import { MAX_CREATIVES_PER_CAMPAIGN } from "@/lib/campaigns/campaign-creative-storage"
import { LINK_VIDEO_ADVICE } from "@/lib/campaigns/campaign-store"

type Params = { params: Promise<{ token: string }> }

/** Add an uploaded file to the booking. Same size and type rules as the advertiser app. */
export async function POST(req: Request, { params }: Params) {
  const opened = await openBooking(req, params, { bucket: "booking-creative", limit: 30, windowSeconds: 3600 })
  if (opened.error) return opened.error
  const { booking } = opened
  if (!linkCanEdit(booking)) return jsonError("Artwork can't change now. Contact us if something is wrong.", 409)
  if (booking.creatives.length >= MAX_CREATIVES_PER_CAMPAIGN) {
    return jsonError(`A campaign can hold at most ${MAX_CREATIVES_PER_CAMPAIGN} files`, 400)
  }

  const response = await attachDirectUpload(await req.json().catch(() => null), booking, {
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
