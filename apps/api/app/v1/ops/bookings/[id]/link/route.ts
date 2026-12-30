import { NextResponse } from "next/server"

import { bookingLinkSchema } from "@workspace/ops-contracts"

import { jsonError, parseId, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { loadOpsBooking, mintBookingLink } from "@/lib/bookings/booking-links"
import { emailBookingLink } from "@/lib/bookings/booking-notify"

type Params = { params: Promise<{ id: string }> }

/** A link to the booking's page, to copy or to email again. */
export async function POST(req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)
  const parsed = await parseJsonBody(req, bookingLinkSchema)
  if ("error" in parsed) return parsed.error

  const booking = await loadOpsBooking(id)
  if (!booking) return jsonError("Not found", 404)
  if (booking.status === "cancelled") return jsonError("This booking was cancelled", 409)
  if (parsed.data.email && !booking.contact_email) return jsonError("There's no email on this booking", 400)

  const url = await mintBookingLink(id)
  const emailed = parsed.data.email ? await emailBookingLink(booking, booking.org?.name ?? "", url) : false
  if (parsed.data.email && !emailed) return jsonError("The email couldn't be sent. Copy the link instead.", 409)
  return NextResponse.json({ url, emailed })
}
