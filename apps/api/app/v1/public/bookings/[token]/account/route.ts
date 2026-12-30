import { NextResponse } from "next/server"

import { jsonError } from "@/lib/api-utils"
import { emailClaimLink } from "@/lib/bookings/booking-notify"
import { openBooking } from "@/lib/bookings/public-booking"

type Params = { params: Promise<{ token: string }> }

/** "Create an account": emails the claim link to the address on the booking, never returns it. Whoever
 * holds a forwarded link can ask for it, but only that inbox receives it. */
export async function POST(req: Request, { params }: Params) {
  const opened = await openBooking(req, params, { bucket: "booking-account", limit: 3, windowSeconds: 3600 })
  if (opened.error) return opened.error
  const { booking } = opened
  if (booking.org?._count.members) return jsonError("Someone already has an account for this. Sign in to see it.", 409)
  if (!booking.contact_email) return jsonError("There's no email on this booking yet. Contact us to add one.", 400)
  if (!(await emailClaimLink(booking.org_id, booking.contact_email, booking.name))) {
    return jsonError("The email couldn't be sent. Try again shortly.", 409)
  }
  return NextResponse.json({ success: true })
}
