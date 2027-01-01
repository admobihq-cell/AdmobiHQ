import { nairobiDay } from "./analytics"
import type { FinanceSummaryDto, InvoiceStatus, StatusTone, WalletTransactionKind } from "./analytics"
import { MIN_ONLINE_PAYMENT_KES, type CheckoutStartDto } from "./billing-answers"
import { BILLING_PAYMENT_METHOD_LABELS } from "./billing-document"
import type {
  BillingDocumentDto,
  BillingDocumentKind,
  BillingDocumentStatus,
  BillingPaymentDto,
  BillingPaymentState,
  CustomerBillingDocumentDto,
} from "./billing-document"
import { formatKes } from "./format"
import type { PaymentStatusDto } from "./payments"

export const KIND_LABELS: Record<WalletTransactionKind, string> = {
  top_up: "Top-up",
  spend: "Spend",
  refund: "Refund",
  adjustment: "Adjustment",
  cash_refund: "Refund to payer",
}

export const INVOICE_STATUS: Record<InvoiceStatus, { label: string; tone: StatusTone }> = {
  issued: { label: "Open", tone: "neutral" },
  paid: { label: "Paid", tone: "good" },
  overdue: { label: "Overdue", tone: "serious" },
  void: { label: "Void", tone: "neutral" },
}

/** Pill for a quote or invoice ops wrote by hand. Unpaid and overdue read red, as on the PDF. */
export function billingDocumentStatus(doc: CustomerBillingDocumentDto): { label: string; tone: StatusTone } {
  if (doc.status === "void") return { label: "Void", tone: "neutral" }
  if (doc.kind === "quote") {
    if (doc.status === "accepted") return { label: "Accepted", tone: "good" }
    if (doc.status === "declined") return { label: "Declined", tone: "neutral" }
    return { label: "Quote", tone: "neutral" }
  }
  switch (doc.paymentState) {
    case "paid":
      return { label: "Paid", tone: "good" }
    case "part_paid":
      return { label: "Part-paid", tone: "warning" }
    case "overdue":
      return { label: "Overdue", tone: "serious" }
    default:
      return { label: "Unpaid", tone: "serious" }
  }
}

/** One label and tone per document state, shared by the list and the editor on ops web and mobile.
 * Unpaid and overdue invoices read red, as on the PDF. */
export function billingPillProps(doc: {
  kind: BillingDocumentKind
  status: BillingDocumentStatus
  paymentState: BillingPaymentState | null
}): { label: string; tone: StatusTone } {
  if (doc.status === "draft") return { label: "Draft", tone: "neutral" }
  if (doc.status === "void") return { label: "Void", tone: "neutral" }
  if (doc.kind === "quote") {
    if (doc.status === "accepted") return { label: "Accepted", tone: "good" }
    if (doc.status === "declined") return { label: "Declined", tone: "neutral" }
    return { label: "Sent", tone: "warning" }
  }
  switch (doc.paymentState) {
    case "paid":
      return { label: "Paid", tone: "good" }
    case "part_paid":
      return { label: "Part-paid", tone: "warning" }
    case "overdue":
      return { label: "Overdue", tone: "serious" }
    default:
      return { label: "Unpaid", tone: "serious" }
  }
}

/** "3 Nov 2026", in Nairobi time. Accepts an ISO timestamp or a plain YYYY-MM-DD day. */
export function formatDate(value: string): string {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00Z`) : new Date(value)
  return date.toLocaleDateString("en-KE", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Nairobi",
  })
}

/** A signed amount for a ledger: credits read "+KES 500", debits "-KES 500". */
export function signedKes(value: number, format: (n: number) => string): string {
  return `${value > 0 ? "+" : ""}${format(value)}`
}

/** "14 Dec", counting from today. */
function runOutDate(days: number, now: Date): string {
  const date = new Date(now.getTime() + days * 86_400_000)
  return date.toLocaleDateString("en-KE", { day: "numeric", month: "short", timeZone: "Africa/Nairobi" })
}

/** The headline and its explanation, in the advertiser's terms: covered until when, or short by how much. */
export function fundingCopy(summary: FinanceSummaryDto, now: Date = new Date()): { headline: string; detail: string } {
  const { funding } = summary
  const available = summary.availableKes ?? 0
  if (funding.level === "untracked") {
    return {
      headline: "Top up to start running campaigns",
      detail: "Your balance, and how long it lasts at your pace of spend, appear after your first top-up.",
    }
  }
  if (available < 0 && summary.committedKes === 0) {
    return {
      headline: `Your balance is ${formatKes(-available)} below zero`,
      detail: "More has gone out than you paid in; the breakdown below shows where. Anything you pay next covers this first.",
    }
  }
  if (funding.level === "short") {
    return {
      headline: `Your active budgets need ${formatKes(-available)} more than you have`,
      detail: "Top up to keep every live and scheduled campaign running.",
    }
  }
  if (funding.runwayDays === null) {
    return {
      headline: `${formatKes(available)} available`,
      detail: "There is no recent spending to project a run-out date from.",
    }
  }
  const pace = `${formatKes(available)} available, about ${funding.runwayDays} day${funding.runwayDays === 1 ? "" : "s"} at your last 30 days of spend.`
  return funding.level === "low"
    ? { headline: `Your funds run out around ${runOutDate(funding.runwayDays, now)}`, detail: `Top up soon to keep campaigns running. ${pace}` }
    : { headline: `You're covered until about ${runOutDate(funding.runwayDays, now)}`, detail: pace }
}

/* ---- Paying an invoice and answering a quote: the same words on the web and on phones ---- */

/** "KES 1,250.50", "KES 1,250". For what is owed or charged, where `formatKes` would round the cents away. */
export function exactKes(value: number): string {
  const amount = Math.abs(value).toLocaleString("en-KE", { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })
  return `${value < 0 ? "-" : ""}KES ${amount}`
}

/** Where the re-read of a document stands after paying or answering it went wrong. */
export type DocumentCheck = "checking" | "checked" | "unchecked"

/**
 * What to say when paying or answering didn't work. The API's own message, unless no answer came: then nobody knows
 * yet, so it never says that it failed.
 */
export function documentProblem(error: unknown, kind: BillingDocumentKind, check: DocumentCheck): string {
  const { status, body, message } = error as { status?: number; body?: { error?: string } | null; message?: string }
  const answered = status !== undefined && (status < 500 || Boolean(body?.error))
  if (answered && message) return message
  if (check === "checking") return `We lost the connection. We're checking the ${kind} now.`
  if (check === "checked") return `We lost the connection, so we checked the ${kind} again. What you see here is up to date.`
  return `We lost the connection and couldn't check the ${kind} yet. Try again when you're back online.`
}

/**
 * Call before opening Paystack. The page can be for another amount than the button said, when a payment or refund
 * landed since the invoice was read. Throws, so the invoice is read again and nobody pays an amount they didn't see.
 */
export function assertCheckoutAmount(start: CheckoutStartDto, saidKes: number): void {
  if (Math.round(start.amountKes * 100) === Math.round(saidKes * 100)) return
  throw Object.assign(new Error(`The amount to pay is now ${exactKes(start.amountKes)}. Check it, then press Pay again.`), { status: 409 })
}

/** What a customer should know about a document beyond its figures. `payOnline`: the `invoice_payments` flag. */
export function customerDocumentNotes(
  doc: CustomerBillingDocumentDto,
  payOnline: boolean,
  today: string = nairobiDay(new Date()),
): string[] {
  const answeredOn = doc.decidedAt ? ` on ${formatDate(doc.decidedAt)}` : ""
  if (doc.kind === "quote") {
    if (doc.status === "void") return ["This quote was cancelled."]
    if (doc.status === "declined") return [`This quote was declined${answeredOn}.`]
    if (doc.converted) return ["We've made an invoice from this quote."]
    if (doc.status === "accepted") return [`This quote was accepted${answeredOn}. We'll send you an invoice.`]
    return doc.dueDate < today ? [`This quote expired on ${formatDate(doc.dueDate)}. Ask us for a new one.`] : []
  }
  if (doc.status === "void") {
    return [`This invoice was cancelled.${doc.paidKes > 0 ? ` Our team will contact you about the ${exactKes(doc.paidKes)} you paid.` : ""}`]
  }
  const notes: string[] = []
  if (doc.overpaidKes) notes.push(`You paid ${exactKes(doc.overpaidKes)} more than was owed. Our team will contact you.`)
  if (payOnline && doc.balanceKes > 0 && doc.balanceKes < MIN_ONLINE_PAYMENT_KES) {
    notes.push(`${exactKes(doc.balanceKes)} is too small to pay online. Use the payment details on the invoice.`)
  }
  if (doc.campaignName) {
    notes.push(`Paying this invoice doesn't pay for the campaign ${doc.campaignName}. The campaign is paid for separately.`)
  }
  return notes
}

/** Where an invoice stands after a payment on it landed. */
export function invoiceStanding(doc: CustomerBillingDocumentDto): string {
  if (doc.status === "void" || doc.overpaidKes) return customerDocumentNotes(doc, false)[0]!
  return doc.balanceKes > 0 ? `${exactKes(doc.balanceKes)} is still owed.` : "It's fully paid."
}

/** What the page after Paystack says about an invoice. Its money is never balance, so nothing here may say so. */
export function invoicePaymentCopy(
  payment: Pick<PaymentStatusDto, "status" | "amountKes" | "documentNumber">,
): { title: string; body: string } {
  const invoice = payment.documentNumber ? `invoice ${payment.documentNumber}` : "your invoice"
  switch (payment.status) {
    case "success":
      return { title: "Payment received", body: `${exactKes(payment.amountKes)} paid on ${invoice}.` }
    case "failed":
      return { title: "Payment didn't go through", body: `This payment for ${invoice} didn't go through. You can try again from the invoice.` }
    case "abandoned":
      return { title: "You haven't paid yet", body: `This payment for ${invoice} wasn't finished. You can pay whenever you're ready.` }
    case "amount_mismatch":
      return { title: "We're checking your payment", body: `Your payment for ${invoice} needs a manual check. We'll update you within one working day.` }
    default:
      return { title: "Waiting for your payment", body: `Finish paying on the Paystack page. We'll update ${invoice} the moment it clears.` }
  }
}

/** For ops: who answered a quote and when. Null until it's answered. Never prints a customer's user id. */
export function quoteAnswer(doc: Pick<BillingDocumentDto, "status" | "decidedAt" | "decidedBy">): string | null {
  if (doc.status !== "accepted" && doc.status !== "declined") return null
  const word = doc.status === "accepted" ? "Accepted" : "Declined"
  const on = doc.decidedAt ? ` on ${formatDate(doc.decidedAt)}` : ""
  if (!doc.decidedBy) return `${word}${on}`
  // Staff are kept by email, customers by user id.
  return doc.decidedBy.includes("@") ? `${word}${on}, recorded by ${doc.decidedBy}` : `${word} by the customer online${on}`
}

/** For ops: how money on an invoice came. Online rows can also be refunds and disputes; their note says which. */
export function documentPaymentLabel(payment: Pick<BillingPaymentDto, "method" | "online">): string {
  const method = BILLING_PAYMENT_METHOD_LABELS[payment.method]
  return payment.online ? `Online, ${payment.method === "other" ? "Paystack" : method}` : method
}
