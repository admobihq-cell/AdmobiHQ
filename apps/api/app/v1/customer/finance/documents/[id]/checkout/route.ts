import { NextResponse } from "next/server"

import { formatKes, MIN_ONLINE_PAYMENT_KES, type CheckoutStartDto } from "@workspace/ops-contracts"

import { jsonError, parseId, requireCustomerPermissionAccess } from "@/lib/api-utils"
import { getCustomerBillingDocument } from "@/lib/billing/documents"
import { checkoutErrorResponse } from "@/lib/payments/checkout-errors"
import { PaystackError } from "@/lib/payments/paystack"
import { settlePayment } from "@/lib/payments/settle-payment"
import { payerEmail, startCheckout } from "@/lib/payments/start-checkout"
import { prisma } from "@/lib/prisma"

type Params = { params: Promise<{ id: string }> }

/** Paystack says it has no such transaction. A 400 can mean other things, so it must say so. */
const neverOpened = (error: unknown) =>
  error instanceof PaystackError && (error.status === 404 || (error.status === 400 && /not found/i.test(error.message)))

/** Pay all that is still owed on an invoice. No body: the amount is always our own figure. Needs `billing:write`. */
export async function POST(_req: Request, { params }: Params) {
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
    // An earlier payment may have gone through without us hearing yet. Ask first, or they could pay twice.
    const open = await prisma.payment.findMany({
      where: { billing_document_id: id, status: "initiated" },
      orderBy: { created_at: "desc" },
      take: 5,
      select: { reference: true },
    })
    for (const { reference } of open) {
      try {
        await settlePayment(reference)
      } catch (error) {
        // We saved the payment but its page never opened. With any other error the money may have arrived, so
        // don't open another page.
        if (!neverOpened(error)) throw error
      }
    }
    if (open.length > 0) doc = (await getCustomerBillingDocument(orgId, id)) ?? doc

    if (doc.balanceKes === 0) return jsonError("This invoice is already paid", 409)
    if (doc.balanceKes < MIN_ONLINE_PAYMENT_KES) {
      return jsonError(`${formatKes(doc.balanceKes)} is too small to pay online. Use the payment details on the invoice.`, 409)
    }
    const checkout: CheckoutStartDto = await startCheckout({ orgId, campaignId: null, billingDocumentId: id, amountKes: doc.balanceKes, userId, email })
    return NextResponse.json(checkout)
  } catch (error) {
    return checkoutErrorResponse(error)
  }
}
