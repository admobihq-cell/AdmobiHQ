import { NextResponse } from "next/server"

import {
  computeBillingTotals,
  exportFileName,
  nairobiDay,
  type BillingDocumentInput,
  type BillingDocumentKind,
  type BillingDocumentStatus,
  type BillingPaymentState,
  type CompanyDetails,
  type CompanySeller,
  type InvoiceDto,
  payToLines,
} from "@workspace/ops-contracts"

import { latin1 } from "@/lib/pdf/latin1"
import { renderPdf } from "@/lib/pdf/render-pdf"
import {
  BILLING_PDF_FOOTER,
  BillingDocumentPdf,
  type BillingDocumentPdfProps,
  type PdfPill,
} from "@/lib/pdf/templates/billing-document-pdf"

/** The status pill printed under the number. Quotes in flight carry none. */
export function pillFor(
  kind: BillingDocumentKind,
  status: BillingDocumentStatus,
  state: BillingPaymentState | null
): PdfPill | null {
  if (status === "draft") return { label: "DRAFT", tone: "grey" }
  if (status === "void") return { label: "VOID", tone: "grey" }
  if (kind === "quote") return null
  switch (state) {
    case "paid":
      return { label: "PAID", tone: "green" }
    case "part_paid":
      return { label: "PART-PAID", tone: "amber" }
    case "overdue":
      return { label: "OVERDUE", tone: "red" }
    default:
      return { label: "UNPAID", tone: "red" }
  }
}

type PdfSource = BillingDocumentInput & {
  number: string | null
  status: BillingDocumentStatus
  campaignName: string | null
  paidKes: number
  paymentState: BillingPaymentState | null
  /** Copied when it was sent. */
  seller: CompanySeller | null
}

/** Where to pay, on an invoice that is still owed. */
const payTo = (seller: CompanySeller, owed: boolean) =>
  owed ? payToLines(seller).map(([label, value]): [string, string] => [label, latin1(value)]) : []

/** Saved document or unsaved editor state → template props. A draft prints `company` as it stands now. Every string goes through latin1(). */
export function toBillingPdfProps(doc: PdfSource, company: CompanyDetails): BillingDocumentPdfProps {
  const seller = doc.seller ?? company
  const totals = computeBillingTotals(doc)
  const showPaid = doc.kind === "invoice" && doc.paidKes > 0
  return {
    company: seller,
    payTo: payTo(seller, doc.kind === "invoice" && doc.status !== "void" && doc.paymentState !== "paid"),
    kind: doc.kind,
    number: doc.number ? latin1(doc.number) : null,
    pill: pillFor(doc.kind, doc.status, doc.paymentState),
    customer: {
      name: latin1(doc.customer.name),
      contact: latin1(doc.customer.contact),
      email: latin1(doc.customer.email),
      phone: latin1(doc.customer.phone),
      address: latin1(doc.customer.address),
      taxPin: latin1(doc.customer.taxPin),
    },
    issueDate: doc.issueDate,
    dueDate: doc.dueDate,
    reference: latin1(doc.reference),
    campaignName: doc.campaignName ? latin1(doc.campaignName) : null,
    lines: doc.lines.map((line, i) => ({
      description: latin1(line.description),
      unit: latin1(line.unit),
      quantity: line.quantity,
      unitPriceKes: line.unitPriceKes,
      amountKes: totals.lineAmounts[i]!,
    })),
    subtotalKes: totals.subtotalKes,
    discountPct: doc.discountPct,
    discountKes: totals.discountKes,
    taxPct: doc.taxPct,
    taxKes: totals.taxKes,
    feeLabel: latin1(doc.feeLabel),
    feeKes: totals.feeKes,
    totalKes: totals.totalKes,
    paidKes: showPaid ? doc.paidKes : null,
    balanceKes: showPaid ? Math.round(Math.max(totals.totalKes - doc.paidKes, 0) * 100) / 100 : null,
    note: latin1(doc.note),
    paymentInstructions: latin1(doc.paymentInstructions),
    terms: latin1(doc.terms),
  }
}

/**
 * What the editor's live preview renders. A saved document that is no longer a
 * draft is fixed, so it renders from the saved copy and the request body is
 * ignored — otherwise its real number and PAID pill could be printed over
 * made-up lines. A draft (or unsaved form) renders the body, with the saved
 * number and payments when there is one.
 */
export function previewPdfProps(
  body: BillingDocumentInput,
  saved: PdfSource | null,
  campaignName: string | null,
  company: CompanyDetails
): BillingDocumentPdfProps {
  if (saved && saved.status !== "draft") return toBillingPdfProps(saved, company)
  return toBillingPdfProps({
    ...body,
    kind: saved?.kind ?? body.kind,
    number: saved?.number ?? null,
    status: "draft",
    campaignName,
    paidKes: saved?.paidKes ?? 0,
    paymentState: null,
    seller: null,
  }, company)
}

const RECEIPT_PILL: Record<InvoiceDto["status"], PdfPill> = {
  issued: { label: "UNPAID", tone: "red" },
  overdue: { label: "OVERDUE", tone: "red" },
  paid: { label: "PAID", tone: "green" },
  void: { label: "VOID", tone: "grey" },
}

/**
 * A Paystack receipt (the `invoices` table) in the same layout as the invoices
 * ops writes, so every invoice an advertiser downloads looks alike. The row is
 * an immutable snapshot of what was billed; nothing is recomputed from it.
 */
export function receiptPdfProps(
  invoice: InvoiceDto,
  org: { name: string; billingEmail: string | null; taxPin: string | null },
  company: CompanyDetails,
  /** Copied when it was issued. */
  copied: CompanySeller | null
): BillingDocumentPdfProps {
  const paid = invoice.status === "paid"
  const seller = copied ?? company
  const taxPct = invoice.subtotalKes > 0 ? Math.round((invoice.taxKes / invoice.subtotalKes) * 10000) / 100 : 0
  return {
    company: seller,
    payTo: payTo(seller, invoice.status === "issued" || invoice.status === "overdue"),
    kind: "invoice",
    number: latin1(invoice.number),
    pill: RECEIPT_PILL[invoice.status],
    customer: {
      name: latin1(org.name),
      contact: "",
      email: latin1(org.billingEmail),
      phone: "",
      address: "",
      taxPin: latin1(org.taxPin),
    },
    issueDate: invoice.issuedOn,
    dueDate: invoice.dueOn,
    reference: invoice.periodStart === invoice.periodEnd ? "" : `Period ${invoice.periodStart} to ${invoice.periodEnd}`,
    campaignName: invoice.campaignName ? latin1(invoice.campaignName) : null,
    lines: invoice.lines.map((line) => ({
      description: latin1(line.description),
      unit: "",
      quantity: 1,
      unitPriceKes: line.amountKes,
      amountKes: line.amountKes,
    })),
    subtotalKes: invoice.subtotalKes,
    discountPct: 0,
    discountKes: 0,
    taxPct,
    taxKes: invoice.taxKes,
    feeLabel: "",
    feeKes: 0,
    totalKes: invoice.totalKes,
    paidKes: paid ? invoice.totalKes : null,
    balanceKes: paid ? 0 : null,
    note: paid && invoice.paidAt ? `Paid online via Paystack on ${nairobiDay(new Date(invoice.paidAt))}. Thank you.` : "",
    paymentInstructions: paid ? "" : latin1(company.paymentInstructions),
    terms: "",
  }
}

/** PDF bytes for a document, with the customer-facing footer. */
export function renderBillingDocumentPdf(props: BillingDocumentPdfProps): Promise<Uint8Array> {
  const label = props.kind === "quote" ? "Quote" : "Invoice"
  return renderPdf(<BillingDocumentPdf {...props} />, {
    footer: BILLING_PDF_FOOTER,
    metadata: {
      title: `Admobi - ${label} ${props.number ?? "draft"}`,
      authors: ["Admobi"],
      creationDate: new Date().toISOString().slice(0, 10),
    },
  })
}

/** `attachment` for downloads, `inline` for the editor preview. */
export function pdfResponse(bytes: Uint8Array, kind: BillingDocumentKind, number: string | null, disposition: "attachment" | "inline") {
  const filename = exportFileName(kind, (number ?? "draft").replaceAll("/", "-"), "pdf")
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${disposition}; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  })
}
