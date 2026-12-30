import { NextResponse } from "next/server"

import { bookingPaymentSchema, formatKes } from "@workspace/ops-contracts"

import { auditFromOpsUser } from "@/lib/audit"
import { jsonError, parseId, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { announceFunded, bookingChanged, bookingErrorResponse } from "@/lib/bookings/booking-http"
import { mintBookingLink } from "@/lib/bookings/booking-links"
import { tellBookingContact } from "@/lib/bookings/booking-notify"
import { recordBookingPayment } from "@/lib/bookings/booking-store"
import { prisma } from "@/lib/prisma"

type Params = { params: Promise<{ id: string }> }

/** Record a bank, M-Pesa or cash payment that has arrived, and pay for the booking with it. Needs `finances`. */
export async function POST(req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("finances")
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)
  const parsed = await parseJsonBody(req, bookingPaymentSchema)
  if ("error" in parsed) return parsed.error

  let result
  try {
    result = await recordBookingPayment(auth.access, id, parsed.data)
  } catch (error) {
    return bookingErrorResponse(error)
  }
  const campaign = await prisma.campaign.findUniqueOrThrow({ where: { id } })
  const amount = formatKes(parsed.data.amountKes)
  await auditFromOpsUser(auth.access, {
    action: "create",
    entity_type: "wallet_transaction",
    entity_id: id,
    org_id: campaign.org_id,
    summary: `Recorded ${amount} (${parsed.data.method}, ${parsed.data.reference}) for campaign #${id} "${campaign.name}"`,
  })
  await bookingChanged(id, auth.access)
  const funded = !!result.submitted || result.awaitingArtwork
  await tellBookingContact(campaign, {
    title: `We received ${amount}`,
    body: funded
      ? `${campaign.name} is paid for and its space is booked.`
      : result.dueKes > 0
        ? `Thank you. ${formatKes(result.dueKes)} is still to pay for ${campaign.name}.`
        : `Thank you. We'll contact you about ${campaign.name}: something needs sorting out before it can be booked.`,
    cta: { label: "View your booking", href: await mintBookingLink(id) },
  })
  await announceFunded(id, result, true)
  return NextResponse.json({ funded, dueKes: result.dueKes, spaceProblem: result.spaceProblem }, { status: 201 })
}
