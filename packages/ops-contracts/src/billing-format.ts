import type { FinanceSummaryDto, InvoiceStatus, StatusTone, WalletTransactionKind } from "./analytics"
import type { BillingDocumentKind, BillingDocumentStatus, BillingPaymentState, CustomerBillingDocumentDto } from "./billing-document"
import { formatKes } from "./format"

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
