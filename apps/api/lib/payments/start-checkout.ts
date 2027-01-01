import { randomBytes } from "node:crypto"

import type { PaymentStatus, PaymentStatusDto } from "@workspace/ops-contracts"

import { assertOrgMayAct } from "@/lib/access/restrictions"
import { documentStanding } from "@/lib/billing/documents"
import { getCustomerEmail } from "@/lib/customer/customer-clerk"
import { assertNotPaused } from "@/lib/pauses"
import { lockOrg } from "@/lib/payments/funding"
import { initializeTransaction } from "@/lib/payments/paystack"
import { invoiceNumber, settlePayment } from "@/lib/payments/settle-payment"
import { prisma } from "@/lib/prisma"

/** Paystack's KES minimum. A smaller "due" is rounded up; the extra is credit. */
export const PAYSTACK_MIN_KES = 3
const REUSE_WINDOW_MS = 30 * 60_000
/** The return page polls this; after 20 s we stop waiting for the webhook and ask Paystack. */
const SELF_VERIFY_AFTER_MS = 20_000

/** How long a page may take to open. Later the server that was opening it must have died, so a new one may start. */
const OPENING_MS = 2 * 60_000

export class CheckoutConfigError extends Error {}
/** Can't open a page now. The message is for the customer. */
export class CheckoutConflictError extends Error {}

const newReference = () => `adm-pay-${randomBytes(6).toString("hex")}`

/** Paystack needs an email. Prefer the payer's Clerk address, then the org's billing address. */
export async function payerEmail(userId: string, orgId: number): Promise<string | null> {
  const own = await getCustomerEmail(userId)
  if (own) return own
  const org = await prisma.advertiserOrg.findUnique({ where: { id: orgId }, select: { billing_email: true } })
  return org?.billing_email?.trim() || null
}

const pageUrl = (payment: { raw_event: unknown } | null) => (payment?.raw_event as { authorization_url?: string } | null)?.authorization_url

/**
 * Saves the payment for an invoice's page, or finds the one already open. All under the invoice's lock, so a double
 * click can't open two pages, and the invoice is still unpaid and not cancelled. Paystack is called after it commits.
 */
async function claimInvoicePage(input: { orgId: number; documentId: number; amountKes: number; userId: string | null }) {
  return prisma.$transaction(
    async (tx) => {
      // The org first, like settling does.
      await lockOrg(tx, input.orgId)
      const [doc] = await tx.$queryRaw<{ total_kes: unknown }[]>`SELECT total_kes FROM billing_documents WHERE id = ${input.documentId} FOR UPDATE`
      if (!doc) throw new CheckoutConflictError("This invoice was cancelled")
      const standing = await documentStanding(tx, input.documentId)
      if (standing.status !== "sent") throw new CheckoutConflictError("This invoice was cancelled")
      if (Math.min(standing.balanceKes, Number(doc.total_kes)) !== input.amountKes) {
        throw new CheckoutConflictError("The amount owed on this invoice just changed. Please try again.")
      }
      const open = await tx.payment.findMany({
        where: { billing_document_id: input.documentId, status: "initiated", created_at: { gte: new Date(Date.now() - REUSE_WINDOW_MS) } },
        orderBy: { created_at: "desc" },
      })
      if (open.some((p) => !pageUrl(p) && p.created_at.getTime() > Date.now() - OPENING_MS)) {
        throw new CheckoutConflictError("Your payment page is already opening. Try again in a moment.")
      }
      const payment =
        open.find((p) => pageUrl(p) && Number(p.amount_kes) === input.amountKes) ??
        (await tx.payment.create({
          data: { org_id: input.orgId, billing_document_id: input.documentId, reference: newReference(), amount_kes: input.amountKes, created_by: input.userId },
        }))
      return payment
    },
    { maxWait: 10_000, timeout: 20_000 },
  )
}

/**
 * Starts (or reuses) a hosted Paystack checkout. The amount is always computed
 * by the caller from our own rows — never taken from the request for a campaign.
 * Throws AccountRestrictedError for a suspended organization, invoices included.
 */
export async function startCheckout(input: {
  orgId: number
  campaignId: number | null
  /** An invoice ops sent. Its money never touches the balance or the campaign, so the payment carries no campaign. */
  billingDocumentId?: number
  amountKes: number
  /** Null when paid from a booking link: there is no account. */
  userId: string | null
  email: string
  /** Where Paystack sends them back; the advertiser app's return page by default. */
  callbackUrl?: string
}): Promise<{ authorizationUrl: string; reference: string; amountKes: number }> {
  // Above the reuse below, so a paused or suspended checkout can't be reopened either.
  await assertNotPaused("payments")
  await assertOrgMayAct(input.orgId)
  const callbackUrl = input.callbackUrl ?? process.env.PAYSTACK_CALLBACK_URL?.trim()
  if (!callbackUrl || !/^https?:\/\//.test(callbackUrl)) throw new CheckoutConfigError("PAYSTACK_CALLBACK_URL is not set")

  const billingDocumentId = input.billingDocumentId ?? null
  const campaignId = billingDocumentId === null ? input.campaignId : null
  const dueKes = Math.round(input.amountKes * 100) / 100
  // On an invoice the extra would be an overpayment, not credit.
  if (billingDocumentId !== null && dueKes < PAYSTACK_MIN_KES) throw new RangeError("Too small to pay online")
  const amountKes = Math.max(PAYSTACK_MIN_KES, dueKes)

  // Double click / second tab: hand back the checkout already open.
  const existing =
    billingDocumentId !== null
      ? await claimInvoicePage({ orgId: input.orgId, documentId: billingDocumentId, amountKes, userId: input.userId })
      : await prisma.payment.findFirst({
          where: {
            org_id: input.orgId,
            campaign_id: campaignId,
            // A top-up of the same amount must never reopen an invoice's page.
            billing_document_id: null,
            amount_kes: amountKes,
            status: "initiated",
            created_at: { gte: new Date(Date.now() - REUSE_WINDOW_MS) },
          },
          orderBy: { created_at: "desc" },
        })
  const existingUrl = pageUrl(existing)
  if (existing && existingUrl) {
    return { authorizationUrl: existingUrl, reference: existing.reference, amountKes }
  }

  const payment =
    billingDocumentId !== null && existing
      ? existing
      : await prisma.payment.create({
          data: { org_id: input.orgId, campaign_id: campaignId, reference: newReference(), amount_kes: amountKes, created_by: input.userId },
        })
  const { reference } = payment

  try {
    const { authorizationUrl, accessCode } = await initializeTransaction({
      email: input.email,
      amountKes,
      reference,
      callbackUrl,
      metadata: {
        payment_reference: reference,
        org_id: input.orgId,
        campaign_id: campaignId,
        ...(billingDocumentId === null ? {} : { billing_document_id: billingDocumentId }),
      },
      channels: ["mobile_money", "card"],
    })
    // Kept until settlement overwrites raw_event with the verified transaction,
    // so a reused checkout can send the payer back to the same page.
    await prisma.payment.update({
      where: { id: payment.id },
      data: { raw_event: { authorization_url: authorizationUrl, access_code: accessCode } },
    })
    return { authorizationUrl, reference, amountKes }
  } catch (error) {
    await prisma.payment.update({
      where: { id: payment.id },
      data: { status: "failed", failure_reason: "Paystack initialize failed" },
    })
    throw error
  }
}

/** Org-scoped status for the return page. Asks Paystack itself once the webhook is late. */
export async function refreshPayment(reference: string, orgId: number): Promise<PaymentStatusDto | null> {
  let payment = await prisma.payment.findFirst({ where: { reference, org_id: orgId } })
  if (!payment) return null

  if (payment.status === "initiated" && Date.now() - payment.created_at.getTime() > SELF_VERIFY_AFTER_MS) {
    try {
      await settlePayment(reference)
    } catch (error) {
      // Paystack unreachable: report pending and let the next poll retry.
      console.error("[payments] status refresh failed:", error)
    }
    payment = (await prisma.payment.findFirst({ where: { reference, org_id: orgId } })) ?? payment
  }

  const document = payment.billing_document_id
    ? await prisma.billingDocument.findUnique({ where: { id: payment.billing_document_id }, select: { number: true } })
    : null
  // An invoice payment has no receipt of its own.
  const invoice =
    payment.status === "success" && payment.paid_at && !payment.billing_document_id
      ? await prisma.invoice.findUnique({
          where: { number: invoiceNumber(payment.id, payment.paid_at) },
          select: { id: true, number: true },
        })
      : null
  const campaign = payment.campaign_id
    ? await prisma.campaign.findUnique({ where: { id: payment.campaign_id }, select: { funded_at: true } })
    : null

  return {
    status: payment.status === "initiated" ? "pending" : (payment.status as PaymentStatus),
    amountKes: Number(payment.amount_kes),
    campaignId: payment.campaign_id,
    invoiceId: invoice?.id ?? null,
    reference: payment.reference,
    channel: payment.channel,
    paidAt: payment.paid_at?.toISOString() ?? null,
    invoiceNumber: invoice?.number ?? null,
    campaignSubmitted: campaign ? campaign.funded_at !== null : null,
    billingDocumentId: payment.billing_document_id,
    documentNumber: document?.number ?? null,
  }
}
