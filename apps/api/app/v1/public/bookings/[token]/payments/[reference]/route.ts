import { NextResponse } from "next/server"

import type { BookingPaymentStatusDto } from "@workspace/ops-contracts"

import { jsonError } from "@/lib/api-utils"
import { openBooking } from "@/lib/bookings/public-booking"
import { refreshPayment } from "@/lib/payments/start-checkout"

type Params = { params: Promise<{ token: string; reference: string }> }

const STATUS: Record<string, BookingPaymentStatusDto["status"]> = {
  pending: "pending",
  success: "success",
  amount_mismatch: "review",
}

/** How the payment the customer just came back from is going. Only for payments on this booking. */
export async function GET(req: Request, { params }: Params) {
  const opened = await openBooking(req, params)
  if (opened.error) return opened.error
  const payment = await refreshPayment((await params).reference, opened.booking.org_id)
  if (!payment || payment.campaignId !== opened.booking.id) return jsonError("Not found", 404)
  const body: BookingPaymentStatusDto = {
    status: STATUS[payment.status] ?? "failed",
    amountKes: payment.amountKes,
    paidAt: payment.paidAt,
    channel: payment.channel,
    invoiceNumber: payment.invoiceNumber,
  }
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } })
}
