import {
  ALL_TIME_START,
  MEASUREMENT_LEVEL_LABELS,
  formatCompact,
  formatDate,
  formatKes,
  nairobiDay,
  type CampaignReportDto,
  type ReportRange,
} from "@workspace/ops-contracts"
import { flightRange } from "@workspace/ops-contracts/campaign-flight"

import { bookedPlays, getCampaignReport, getLinkedCampaigns, type ReportScope } from "@/lib/analytics/report-queries"
import { loadCompany } from "@/lib/billing/company"
import { prisma } from "@/lib/prisma"

/** A whole flight as a report range. Built by hand, as the one from a request stops at 366 days. */
export const flightAsRange = (startsOn: string, endsOn: string): ReportRange => ({ start: startsOn, end: endsOn, previous: null })

export type CampaignReportData = {
  report: CampaignReportDto
  playsBooked: number | null
  /** Null until delivery is measured: no rows, or rows that only copy the schedule, say nothing about what ran. */
  playsDelivered: number | null
  deliveryRate: number | null
  /** What plays now, one entry per file. */
  artwork: { name: string; resourceType: string }[]
}

/** Whether a figure for plays delivered means anything yet. */
export const isMeasured = (r: Pick<CampaignReportDto, "hasDeliveryRows" | "measurementLevel">) => r.hasDeliveryRows && r.measurementLevel !== "booked"

/**
 * The numbers of the report page, for the PDF, the email and shared links. `linked` adds the campaigns linked to it,
 * which a shared link must never show. Null for another organization's campaign.
 */
export async function loadCampaignReport(scope: ReportScope & { filters: { campaignId: number } }, { linked }: { linked: boolean }): Promise<CampaignReportData | null> {
  const id = scope.filters.campaignId
  const report = await getCampaignReport(scope)
  if (!report) return null
  const campaign = await prisma.campaign.findFirst({
    where: { id, org_id: scope.orgId },
    select: {
      status: true,
      funded_at: true,
      plays_booked: true,
      creatives: { orderBy: { id: "asc" }, select: { media_asset: { select: { id: true, name: true, resource_type: true } } } },
    },
  })
  if (!campaign) return null
  const files = new Map(campaign.creatives.map(({ media_asset: f }) => [f.id, { name: f.name, resourceType: f.resource_type }]))
  const measured = isMeasured(report)
  return {
    report: linked ? { ...report, ...(await getLinkedCampaigns(scope, id)) } : report,
    playsBooked: bookedPlays(campaign),
    playsDelivered: measured ? report.kpis.playsDelivered : null,
    deliveryRate: measured ? report.kpis.deliveryRate : null,
    artwork: [...files.values()],
  }
}

const count = (n: number) => n.toLocaleString("en-KE")
const percent = (rate: number | null) => (rate === null ? "n/a" : `${Math.round(rate * 100)}%`)
const NOT_MEASURED = "Not measured yet"

/** Money lines are left out entirely when the reader can't see money: those fields are null. */
function summaryOf({ report, playsBooked, playsDelivered, deliveryRate, artwork }: CampaignReportData): { label: string; value: string }[] {
  const { campaign, kpis, budget, linked = [], linkedTotals } = report
  const { impressions } = kpis
  const lines = [
    { label: "Campaign", value: campaign.name },
    { label: "Flight", value: campaign.startsOn && campaign.endsOn ? `${campaign.startsOn} to ${campaign.endsOn}` : "Not scheduled" },
    { label: "Market", value: campaign.market ?? "" },
    { label: "Measurement", value: MEASUREMENT_LEVEL_LABELS[report.measurementLevel] },
  ]
  if (playsBooked !== null) lines.push({ label: "Plays booked", value: count(playsBooked) })
  lines.push({ label: "Plays delivered", value: playsDelivered === null ? NOT_MEASURED : count(playsDelivered) })
  if (playsDelivered !== null) {
    lines.push({ label: "Delivery rate", value: percent(deliveryRate) })
    if (artwork.length > 0) lines.push({ label: "Artwork", value: artwork.map((a) => a.name).join(", ") })
  }
  if (impressions.likely !== null && impressions.low !== null && impressions.high !== null) {
    lines.push({
      label: "Est. impressions",
      value: `${formatCompact(impressions.likely)} (${formatCompact(impressions.low)} to ${formatCompact(impressions.high)})`,
    })
  }
  if (kpis.reach) {
    lines.push({ label: "Est. reach", value: `${formatCompact(kpis.reach.likely!)}${kpis.frequency ? `, ${kpis.frequency.toFixed(1)} views each` : ""}` })
  }
  if (budget.budgetKes !== null) lines.push({ label: "Budget", value: formatKes(budget.budgetKes) })
  if (budget.spentKes !== null) lines.push({ label: "Spent", value: formatKes(budget.spentKes) })
  if (kpis.costPerThousandKes !== null) lines.push({ label: "Cost per 1,000", value: formatKes(kpis.costPerThousandKes) })
  for (const c of linked) {
    const facts = [
      flightRange(c.startsOn, c.endsOn),
      c.playsBooked === null ? null : `${count(c.playsBooked)} plays booked`,
      c.spentKes === null ? null : `${formatKes(c.spentKes)} spent`,
    ]
    lines.push({ label: `Linked campaign #${c.id}`, value: `${c.name}: ${facts.filter(Boolean).join(", ")}` })
  }
  if (linkedTotals?.playsBooked != null) lines.push({ label: "Plays booked, all linked campaigns", value: count(linkedTotals.playsBooked) })
  if (linkedTotals?.spentKes != null) lines.push({ label: "Spent, all linked campaigns", value: formatKes(linkedTotals.spentKes) })
  lines.push({ label: "As of", value: formatDate(new Date()) })
  return lines
}

/** The report as a PDF. Loads the PDF code only when called. */
export async function campaignReportPdf(data: CampaignReportData): Promise<Uint8Array> {
  const { report, playsDelivered, artwork } = data
  const { campaign } = report
  const measured = playsDelivered !== null
  const days = report.dailyLog.filter((d) => Number(d.scheduled) > 0 || Number(d.delivered) > 0)
  const sum = (key: string) => days.reduce((total, d) => total + Number(d[key] ?? 0), 0)
  // "All time" is stored as a start in 2020, which would read as the campaign's own date.
  const period =
    report.range.start !== ALL_TIME_START
      ? `${report.range.start} to ${report.range.end}`
      : campaign.startsOn && campaign.endsOn
        ? `${campaign.startsOn} to ${campaign.endsOn}`
        : "All time"

  const [{ renderPdf }, { CampaignStatementPdf }, { CUSTOMER_PDF_FOOTER }, { latin1 }, company] = await Promise.all([
    import("@/lib/pdf/render-pdf"),
    import("@/lib/pdf/templates/campaign-statement-pdf"),
    import("@/lib/pdf/primitives/brand"),
    import("@/lib/pdf/latin1"),
    loadCompany(),
  ])
  return renderPdf(
    <CampaignStatementPdf
      company={company}
      title="Campaign report"
      subtitle={`${campaign.name} - ${period}`}
      summary={summaryOf(data)}
      {...(measured
        ? {
            headers: ["Date", "Scheduled", "Delivered", "Missed", "Over-delivered"],
            rows: days.map((d) => [String(d.day), count(Number(d.scheduled)), count(Number(d.delivered)), count(Number(d.missed)), count(Number(d.over))]),
            totalsRow: ["Total", count(sum("scheduled")), count(sum("delivered")), count(sum("missed")), count(sum("over"))],
          }
        : {
            headers: ["Artwork", "Type"],
            rows: artwork.length > 0 ? artwork.map((a) => [a.name, a.resourceType === "video" ? "Video" : "Image"]) : [["No artwork", ""]],
          })}
      footnote={
        !measured
          ? "Delivery isn't measured yet, so this report shows what was booked. It doesn't say how many plays ran."
          : report.measurementLevel === "modelled" || report.measurementLevel === "calibrated"
            ? "Impressions and reach are estimates, shown as a likely figure with a low to high range. They are not counted. Delivery rate ignores plays beyond the schedule."
            : "Plays are counted from the vehicle play records. No audience estimate is shown. Delivery rate ignores plays beyond the schedule."
      }
    />,
    {
      footer: CUSTOMER_PDF_FOOTER,
      metadata: {
        title: `Admobi - Campaign report - ${latin1(campaign.name)}`,
        authors: ["Admobi"],
        creationDate: nairobiDay(new Date()),
      },
    },
  )
}
