import type { NextResponse } from "next/server"

import { jsonError } from "@/lib/api-utils"
import { loadBookingByToken, type Booking } from "@/lib/bookings/booking-links"
import { checkRateLimit } from "@/lib/rate-limit"

type Opened = { booking: Booking & { org_id: number }; token: string; error?: undefined } | { booking?: undefined; error: NextResponse }

/**
 * The guard of every /v1/public/bookings route: the link is the credential, and it opens exactly one
 * booking. Reads are limited per address, so links can't be guessed; writes per booking.
 */
export async function openBooking(
  req: Request,
  params: Promise<{ token: string }>,
  write?: { bucket: string; limit: number; windowSeconds: number },
): Promise<Opened> {
  const limited = await checkRateLimit(req, "booking-link", { limit: 60, windowSeconds: 60 })
  if (limited) return { error: limited }
  const { token } = await params
  const booking = await loadBookingByToken(token)
  if (!booking) return { error: jsonError("This link no longer works. Contact us for a new one.", 404) }
  if (write) {
    const { bucket, ...rule } = write
    const capped = await checkRateLimit(req, bucket, { ...rule, identifier: String(booking.id) })
    if (capped) return { error: capped }
  }
  return { booking, token }
}
