import { blankBillingDocument, companySchema, nairobiDay } from "@workspace/ops-contracts"

import { jsonError, parseJsonBody, requireOpsAdminAccess } from "@/lib/api-utils"
import { pdfResponse, renderBillingDocumentPdf, toBillingPdfProps } from "@/lib/billing/pdf-props"

/** A made-up unpaid invoice carrying the details in the form, saved or not. Writes nothing. */
export async function POST(req: Request) {
  const auth = await requireOpsAdminAccess()
  if (auth.error) return auth.error

  const parsed = await parseJsonBody(req, companySchema)
  if ("error" in parsed) return parsed.error
  const company = parsed.data

  const sample = blankBillingDocument({ orgs: [], defaults: company }, nairobiDay(new Date()))
  const props = toBillingPdfProps(
    {
      ...sample,
      customer: { ...sample.customer, name: "Sample customer" },
      lines: [{ description: "Sample campaign", unit: "", quantity: 1, unitPriceKes: 50_000, taxable: false }],
      number: null,
      status: "draft",
      campaignName: null,
      paidKes: 0,
      paymentState: null,
      seller: null,
    },
    company,
  )
  try {
    return pdfResponse(await renderBillingDocumentPdf(props), "invoice", "sample", "inline")
  } catch (error) {
    console.error("[ops/company/sample]", error)
    return jsonError("PDF generation failed", 500)
  }
}
