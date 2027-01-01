import { formatDate, formatKes, nairobiDay, type StatementRowDto } from "@workspace/ops-contracts"

import { listTransactions, monthBounds } from "@/lib/analytics/finance-queries"
import { loadCompany } from "@/lib/billing/company"

/** The statement's own numbers, in the PDF and in the monthly email, so the two can't differ. */
export const statementLines = (s: StatementRowDto): { label: string; value: string }[] => [
  { label: "Opening balance", value: formatKes(s.opening) },
  { label: "Top-ups", value: formatKes(s.topUpsKes) },
  { label: "Spend", value: formatKes(s.spendKes) },
  { label: "Refunds", value: formatKes(s.refundsKes) },
  { label: "Refunds to payer", value: formatKes(s.cashRefundsKes) },
  { label: "Adjustments", value: formatKes(s.adjustmentsKes) },
  { label: "Closing balance", value: formatKes(s.closing) },
]

/** One month of the wallet ledger as a PDF. Only for people who may see money: the caller checks. */
export async function walletStatementPdf(orgId: number, statement: StatementRowDto): Promise<Uint8Array> {
  const { month } = statement
  const { items } = await listTransactions(orgId, { range: monthBounds(month), sort: "date_asc" }, { all: true })
  const [{ renderPdf }, { CampaignStatementPdf }, { CUSTOMER_PDF_FOOTER }, company] = await Promise.all([
    import("@/lib/pdf/render-pdf"),
    import("@/lib/pdf/templates/campaign-statement-pdf"),
    import("@/lib/pdf/primitives/brand"),
    loadCompany(),
  ])
  return renderPdf(
    <CampaignStatementPdf
      company={company}
      title={`Wallet statement ${month}`}
      subtitle="Admobi advertiser account"
      // A late payment can still be dated in a month that has ended.
      summary={[...statementLines(statement), { label: "As of", value: formatDate(new Date()) }]}
      headers={["Date", "Description", "Amount", "Balance"]}
      rows={items.map((t) => [
        nairobiDay(new Date(t.occurredAt)),
        t.campaignName ? `${t.description} (${t.campaignName})` : t.description,
        formatKes(t.amountKes),
        formatKes(t.balanceAfterKes),
      ])}
      totalsRow={["", "Closing balance", "", formatKes(statement.closing)]}
      footnote="This document is a statement of account activity, not a tax invoice."
    />,
    {
      footer: CUSTOMER_PDF_FOOTER,
      metadata: { title: `Admobi - Wallet statement ${month}`, authors: ["Admobi"], creationDate: nairobiDay(new Date()) },
    },
  )
}
