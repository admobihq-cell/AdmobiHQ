import type { NextResponse } from "next/server"

import { AccountRestrictedError, assertOrgMayAct } from "@/lib/access/restrictions"
import { jsonError } from "@/lib/api-utils"
import { loadBookingByToken, type Booking } from "@/lib/bookings/booking-links"
import { LINK_CLOSED } from "@/lib/bookings/booking-store"
import { checkRateLimit } from "@/lib/rate-limit"

type Opened = { booking: Booking & { org_id: number }; token: string; error?: undefined } | { booking?: undefined; error: NextResponse }

/** A suspended organization's links keep showing what was booked, owed and paid, but send nothing in. A link may be
 * held by anyone, so it doesn't say why. Null when it may. */
export async function linkWriteRefusal(orgId: number): Promise<NextResponse | null> {
  try {
    await assertOrgMayAct(orgId)
    return null
  } catch (error) {
    if (!(error instanceof AccountRestrictedError)) throw error
    return jsonError(LINK_CLOSED, 409)
  }
}

/**
 * The guard of every /v1/public/bookings route: the link is the credential, and it opens exactly one
 * booking. Reads are limited per address, so links can't be guessed; writes per booking. Pass `write` from every
 * route that changes something: it is also what stops a suspended organization.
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
    const refused = await linkWriteRefusal(booking.org_id)
    if (refused) return { error: refused }
  }
  return { booking, token }
}
