import { NextResponse } from "next/server"

import { bookingCheckoutSchema } from "@workspace/ops-contracts"

import { AccountRestrictedError } from "@/lib/access/restrictions"
import { jsonError, parseJsonBody } from "@/lib/api-utils"
import { bookingUrl } from "@/lib/bookings/booking-links"
import { LINK_CLOSED, linkCanPay, linkDueKes } from "@/lib/bookings/booking-store"
import { openBooking } from "@/lib/bookings/public-booking"
import { pausedResponse } from "@/lib/pauses"
import { checkoutErrorResponse } from "@/lib/payments/checkout-errors"
import { startCheckout } from "@/lib/payments/start-checkout"
import { prisma } from "@/lib/prisma"
import { holdSlots, refusalMessage, releaseHold } from "@/lib/slots/slot-store"

type Params = { params: Promise<{ token: string }> }

/** Pay from the booking page. The amount is worked out here, now; the space is checked again if the hold ended. */
export async function POST(req: Request, { params }: Params) {
  const opened = await openBooking(req, params, { bucket: "booking-checkout", limit: 20, windowSeconds: 600 })
  if (opened.error) return opened.error
  const { booking, token } = opened

  const parsed = await parseJsonBody(req, bookingCheckoutSchema)
  if ("error" in parsed) return parsed.error
  if (!linkCanPay(booking)) return jsonError("This booking can't be paid for now. Refresh to see where it stands.", 409)

  // Not "bookings": ops promised this space. Before holdSlots, because a failed checkout releases the hold.
  const paused = await pausedResponse("payments")
  if (paused) return paused

  const amountKes = await prisma.$transaction((tx) => linkDueKes(tx, booking))
  if (amountKes <= 0) return jsonError("There's nothing left to pay", 409)

  const known = booking.contact_email ?? booking.org?.billing_email ?? null
  const email = known ?? parsed.data.email
  if (!email) return jsonError("Add an email address for your receipt", 400)

  const refusal = await holdSlots(booking.id)
  if (refusal) return jsonError(refusalMessage(refusal), refusal.reason === "no_space" ? 409 : 400, { slots: refusal })
  // Only when there was none: a link can never change an address ops wrote down.
  if (!known) await prisma.campaign.updateMany({ where: { id: booking.id, contact_email: null }, data: { contact_email: email } })

  try {
    const checkout = await startCheckout({
      orgId: booking.org_id,
      campaignId: booking.id,
      amountKes,
      userId: null,
      email,
      callbackUrl: bookingUrl(token),
    })
    return NextResponse.json(checkout)
  } catch (error) {
    await releaseHold(booking.id)
    // Suspended since the link was opened: startCheckout's answer is written to the organization, not to this reader.
    if (error instanceof AccountRestrictedError) return jsonError(LINK_CLOSED, 409)
    return checkoutErrorResponse(error)
  }
}
