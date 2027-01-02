import { NextResponse } from "next/server"

import { formatKes, MIN_ONLINE_PAYMENT_KES, type CheckoutStartDto } from "@workspace/ops-contracts"

import { jsonError, parseId, requireCustomerPermissionAccess } from "@/lib/api-utils"
import { getCustomerBillingDocument } from "@/lib/billing/documents"
import { checkoutCallback } from "@/lib/payments/app-return"
import { checkoutErrorResponse } from "@/lib/payments/checkout-errors"
import { neverOpened } from "@/lib/payments/paystack"
import { settlePayment } from "@/lib/payments/settle-payment"
import { payerEmail, startCheckout } from "@/lib/payments/start-checkout"
import { prisma } from "@/lib/prisma"

type Params = { params: Promise<{ id: string }> }

/** Pay all that is still owed on an invoice. No body: the amount is always our own figure. Needs `billing:write`. */
export async function POST(req: Request, { params }: Params) {
  const auth = await requireCustomerPermissionAccess("billing:write")
  if (auth.error) return auth.error
  const { userId, orgId } = auth.access

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)

  // Read each time, like a pause. It stops new payments only: settling, refunds and disputes never look at it.
  const flag = await prisma.platformFlag.findUnique({ where: { key: "invoice_payments" }, select: { enabled: true } })
  if (!flag?.enabled) return jsonError("Invoices can't be paid online right now. Use the payment details on the invoice.", 409)

  let doc = await getCustomerBillingDocument(orgId, id)
  if (!doc) return jsonError("Not found", 404)
  if (doc.kind !== "invoice") return jsonError("Only an invoice can be paid", 409)
  if (doc.status !== "sent") return jsonError("This invoice was cancelled", 409)

  const email = await payerEmail(userId, orgId)
  if (!email) return jsonError("Add an email address to your account before paying", 400)

  try {
    // An earlier payment may have gone through without us hearing yet, even on a page we had closed: it can still be
    // paid. Ask first, or they could pay twice.
    const earlier = await prisma.payment.findMany({
      where: { billing_document_id: id, status: { not: "success" } },
      orderBy: { created_at: "desc" },
      take: 10,
      select: { reference: true },
    })
    for (const { reference } of earlier) {
      try {
        const result = await settlePayment(reference, { quiet: true })
        if (result === "in_progress") {
          return jsonError("An earlier payment for this invoice is still going through. Wait a few minutes, then check again.", 409)
        }
        if (result === "amount_mismatch") {
          return jsonError("We're checking an earlier payment for this invoice, so it can't be paid online right now. Our team will contact you.", 409)
        }
      } catch (error) {
        // We saved the payment but its page never opened. With any other error the money may have arrived, so
        // don't open another page.
        if (!neverOpened(error)) throw error
      }
    }
    if (earlier.length > 0) doc = (await getCustomerBillingDocument(orgId, id)) ?? doc
    if (doc.status !== "sent") return jsonError("This invoice was cancelled", 409)

    // Whatever its payments add up to, one page never asks for more than the invoice.
    const dueKes = Math.min(doc.balanceKes, doc.totalKes)
    if (dueKes === 0) return jsonError("This invoice is already paid", 409)
    if (dueKes < MIN_ONLINE_PAYMENT_KES) {
      return jsonError(`${formatKes(dueKes)} is too small to pay online. Use the payment details on the invoice.`, 409)
    }
    const checkout: CheckoutStartDto = await startCheckout({ orgId, campaignId: null, billingDocumentId: id, amountKes: dueKes, userId, email, callbackUrl: checkoutCallback(req) })
    return NextResponse.json(checkout)
  } catch (error) {
    return checkoutErrorResponse(error)
  }
}
