import { NextResponse } from "next/server"

import { jsonError } from "@/lib/api-utils"
import { announceFunded, bookingErrorResponse } from "@/lib/bookings/booking-http"
import { BookingError, linkCanSubmit, submitBooking } from "@/lib/bookings/booking-store"
import { openBooking } from "@/lib/bookings/public-booking"

type Params = { params: Promise<{ token: string }> }

/** "Send for review": the booking is paid for and its artwork is in. */
export async function POST(req: Request, { params }: Params) {
  const opened = await openBooking(req, params, { bucket: "booking-submit", limit: 10, windowSeconds: 600 })
  if (opened.error) return opened.error
  const { booking } = opened
  if (!linkCanSubmit(booking)) return jsonError("This booking can't be sent for review now. Refresh to see where it stands.", 409)

  try {
    const result = await submitBooking(booking.id)
    await announceFunded(booking.id, result, !booking.funded_at)
  } catch (error) {
    if (error instanceof BookingError && error.forLink) return jsonError(error.forLink, error.status)
    return bookingErrorResponse(error)
  }
  return NextResponse.json({ success: true })
}
