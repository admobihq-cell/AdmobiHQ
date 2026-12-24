import { nairobiDay } from "./analytics"
import type { SampleDay } from "./driver-sample"
import { toCsv } from "./format"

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
