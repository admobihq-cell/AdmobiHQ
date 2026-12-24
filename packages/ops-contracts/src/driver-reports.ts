import { nairobiDay } from "./analytics"
import { formatHours, formatKm, shortDay, type SampleDay, type SampleTelemetry } from "./driver-sample"
import { formatKes, toCsv } from "./format"

export type PeriodKey = "this_week" | "last_week" | "this_month" | "last_month"
export type ReportPeriod = { key: PeriodKey; label: string; from: string; to: string; month: string | null }

const DAY_MS = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** Calendar weeks (Monday first) and months, in Nairobi days. */
export function reportPeriods(today: string): ReportPeriod[] {
  const t = Date.parse(`${today}T00:00:00Z`)
  const weekday = (new Date(t).getUTCDay() + 6) % 7
  const monday = t - weekday * DAY_MS
  const [y, m] = today.split("-").map(Number) as [number, number]
  const firstOfMonth = Date.UTC(y, m - 1, 1)
  const firstOfLast = Date.UTC(m === 1 ? y - 1 : y, m === 1 ? 11 : m - 2, 1)
  const thisMonth = today.slice(0, 7)
  const lastMonth = iso(firstOfLast).slice(0, 7)
  return [
    { key: "this_week", label: "This week", from: iso(monday), to: today, month: null },
    { key: "last_week", label: "Last week", from: iso(monday - 7 * DAY_MS), to: iso(monday - DAY_MS), month: null },
    { key: "this_month", label: "This month", from: iso(firstOfMonth), to: today, month: thisMonth },
    { key: "last_month", label: "Last month", from: iso(firstOfLast), to: iso(firstOfMonth - DAY_MS), month: lastMonth },
  ]
}

/** What actually reached the driver between two days. */
export function paidBetween(
  items: readonly { status: string; paidAt: string | null; amountKes: number }[],
  from: string,
  to: string,
): number {
  return items.reduce((sum, p) => {
    if (p.status !== "settled" || !p.paidAt) return sum
    const day = nairobiDay(new Date(p.paidAt))
    return day >= from && day <= to ? sum + p.amountKes : sum
  }, 0)
}

/** The day-by-day table as a spreadsheet. */
export function driverReportCsv(days: SampleDay[]): string {
  return toCsv(
    days.map((d) => ({
      day: d.day,
      logged_hours: d.logged,
      driving_hours: d.driven,
      screen_on_hours: d.hours,
      distance_km: d.km,
      ads_shown: d.plays,
      main_area: d.area ?? "",
    })),
    ["day", "logged_hours", "driving_hours", "screen_on_hours", "distance_km", "ads_shown", "main_area"],
  )
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)

/** The report as a page to print, for phones, which have no `window.print()`. Says which figures are samples. */
export function driverReportHtml({
  driver,
  period,
  days,
  totals,
  paidKes,
}: {
  driver: string
  period: Pick<ReportPeriod, "label" | "from" | "to">
  days: SampleDay[]
  totals: SampleTelemetry["totals"]
  paidKes: number
}): string {
  const table = (rows: [string, string][]) =>
    `<table>${rows.map(([label, value]) => `<tr><td>${label}</td><td class="n">${value}</td></tr>`).join("")}</table>`
  const daily = days
    .map((d) => {
      const cells = d.logged > 0 ? [formatHours(d.logged), formatHours(d.driven), formatHours(d.hours), formatKm(d.km), d.plays.toLocaleString("en-KE")] : ["Off", "", "", "", ""]
      return `<tr><td>${shortDay(d.day)}</td>${cells.map((c) => `<td class="n">${c}</td>`).join("")}<td>${escapeHtml(d.area ?? "")}</td></tr>`
    })
    .join("")
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Admobi driver report</title><style>
@page { size: A4; margin: 18mm 16mm; }
body { font: 11pt/1.45 -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif; color: #1c1a17; margin: 0; }
h1 { font-size: 20pt; margin: 0 0 2mm; } h2 { font-size: 13pt; margin: 8mm 0 2mm; }
p { margin: 0; } .muted { color: #6b665e; } .big { font-size: 18pt; font-weight: 700; }
table { width: 100%; border-collapse: collapse; } thead { display: table-header-group; } tr { page-break-inside: avoid; }
th, td { text-align: left; padding: 1.8mm 2mm 1.8mm 0; border-bottom: 1px solid #e6e1d8; } th { font-size: 9pt; color: #6b665e; }
.n { text-align: right; font-variant-numeric: tabular-nums; } .days { font-size: 9.5pt; } .days td:last-child, .days th:last-child { padding-left: 4mm; }
</style></head><body>
<h1>Driver report</h1>
<p>${escapeHtml(driver)}</p>
<p class="muted">${escapeHtml(period.label)}: ${shortDay(period.from)} to ${shortDay(period.to)} ${period.to.slice(0, 4)}</p>
<h2>Pay</h2>
<p class="muted">Paid to you in this period</p>
<p class="big">${formatKes(paidKes)}</p>
<h2>Your hours (sample)</h2>
${table([["Logged in", formatHours(totals.logged)], ["Driving", formatHours(totals.driven)], ["Screen on", formatHours(totals.hours)]])}
<h2>On the road (sample)</h2>
${table([["Distance", formatKm(totals.km)], ["Days worked", `${totals.activeDays} of ${days.length}`], ["Ads shown", totals.plays.toLocaleString("en-KE")]])}
<h2>Day by day (sample)</h2>
<table class="days"><thead><tr><th>Day</th><th class="n">Logged in</th><th class="n">Driving</th><th class="n">Screen on</th><th class="n">Distance</th><th class="n">Ads</th><th>Main area</th></tr></thead><tbody>${daily}</tbody></table>
<p class="muted" style="margin-top:6mm">Hours, distance and ads are sample figures until your screen reports them. Pay is real.</p>
</body></html>`
}
