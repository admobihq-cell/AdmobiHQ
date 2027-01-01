import { formatDate, nairobiDay, sumNullable } from "@workspace/ops-contracts"
import { flightRange } from "@workspace/ops-contracts/campaign-flight"

import { loadCompany } from "@/lib/billing/company"
import { monthName } from "@/lib/reports/period"

export type MonthCampaign = { name: string; startsOn: string; endsOn: string; /** In this month. Null when plays aren't booked for its format. */ playsBooked: number | null }

const count = (n: number | null) => (n === null ? "Not counted" : n.toLocaleString("en-KE"))

/** The month's campaigns as a PDF. It has no money in it, so every recipient can get it: the wallet statement is a second file. */
export async function monthlyCampaignsPdf(orgName: string, month: string, campaigns: MonthCampaign[]): Promise<Uint8Array> {
  const [{ renderPdf }, { CampaignStatementPdf }, { CUSTOMER_PDF_FOOTER }, company] = await Promise.all([
    import("@/lib/pdf/render-pdf"),
    import("@/lib/pdf/templates/campaign-statement-pdf"),
    import("@/lib/pdf/primitives/brand"),
    loadCompany(),
  ])
  const total = count(sumNullable(campaigns.map((c) => c.playsBooked)))
  return renderPdf(
    <CampaignStatementPdf
      company={company}
      title={`Monthly report, ${monthName(month)}`}
      subtitle={orgName}
      summary={[
        { label: "Campaigns that ran", value: String(campaigns.length) },
        { label: "Plays booked", value: total },
        { label: "As of", value: formatDate(new Date()) },
      ]}
      headers={["Campaign", "Dates", "Plays booked this month"]}
      rows={campaigns.length > 0 ? campaigns.map((c) => [c.name, flightRange(c.startsOn, c.endsOn), count(c.playsBooked)]) : [["No campaigns ran", "", ""]]}
      totalsRow={["Total", "", total]}
      footnote="Plays booked are what was scheduled for the month. They don't say how many ran."
    />,
    { footer: CUSTOMER_PDF_FOOTER, metadata: { title: `Admobi - Monthly report ${month}`, authors: ["Admobi"], creationDate: nairobiDay(new Date()) } },
  )
}
