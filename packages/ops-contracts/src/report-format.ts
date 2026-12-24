import type { CampaignFlightPhase } from "./enums"
import type { DailyPoint, MeasurementLevel, StatusTone } from "./analytics"
import { formatCompact } from "./format"

export { HEALTH_LABEL, HEALTH_TONE, compactOrDash, percentOrDash, rateTone } from "./dashboard-format"

export const PHASE_LABEL: Record<CampaignFlightPhase, string> = {
  unscheduled: "Not scheduled",
  scheduled: "Scheduled",
  live: "Live",
  completed: "Completed",
}

export const NO_DELIVERY_MESSAGE = "Delivery numbers appear here once your campaigns are reporting."
export const NO_MATCH_MESSAGE = "Nothing matches these filters."

/** "0.9M to 1.6M", or null when either end is missing. */
export function rangeText(low: number | null, high: number | null): string | null {
  return low === null || high === null ? null : `${formatCompact(low)} to ${formatCompact(high)}`
}

/**
 * Pacing is shown as percent of schedule. Up to two weeks it stays daily; beyond that it is
 * bucketed into 7-day weeks, weighted by scheduled plays, so a quiet day can't swing a bar.
 */
export function pacingBars(days: DailyPoint[]): { period: string; percent: number | null }[] {
  const shortDay = (day: string) =>
    new Date(`${day}T12:00:00Z`).toLocaleDateString("en-KE", { day: "numeric", month: "short", timeZone: "UTC" })
  if (days.length <= 14) {
    return days.map((d) => ({ period: shortDay(d.day), percent: typeof d.percent === "number" ? d.percent : null }))
  }
  const bars: { period: string; percent: number | null }[] = []
  for (let i = 0; i < days.length; i += 7) {
    const week = days.slice(i, i + 7)
    const scheduled = week.reduce((sum, d) => sum + Number(d.scheduled ?? 0), 0)
    const delivered = week.reduce((sum, d) => sum + Number(d.delivered ?? 0), 0)
    bars.push({
      period: shortDay(week[0]!.day),
      percent: scheduled > 0 ? Math.round((delivered / scheduled) * 1000) / 10 : null,
    })
  }
  return bars
}

/** What each measurement level claims, in plain words. */
export const MEASUREMENT_MEANING: Record<MeasurementLevel, string> = {
  booked:
    "What was scheduled and paid for. There are no play records yet, so nothing here says an ad was seen.",
  logged:
    "Plays recorded as they happened: how many, where and when. It counts plays, not people, so there is no audience estimate.",
  modelled:
    "Plays combined with traffic and footfall counts to estimate how many people saw your ad. Shown as a range.",
  calibrated: "A modelled estimate checked against measured audience data, so the range is tighter.",
}

/** The rest of "How we estimate", after the levels. */
export const ESTIMATE_NOTES = [
  {
    title: "Low, likely and high",
    body: "An estimate is a range, not a single number. Likely is our best estimate. Low and high are the ends of what we think is realistic. Impressions always say “Est.” for this reason.",
  },
  {
    title: "Reach",
    body: "Reach counts people once, however often they saw your ad, so it can’t be added across campaigns. It appears when you look at one campaign.",
  },
  {
    title: "Delivery rate",
    body: "Plays delivered on schedule divided by plays scheduled. Extra plays beyond the schedule are not counted, so they can’t cover for a missed one.",
  },
  {
    title: "Where the data comes from",
    body: "Booked figures come from your campaign schedule. Logged figures come from the play records of the vehicles running your campaign. Modelled and calibrated figures add traffic and audience data on top.",
  },
] as const

/** What each market tends to mean for an ad. */
export const MARKET_NOTES: Record<string, string> = {
  CBD: "Mostly office workers and commuters, on foot and in matatus.",
  Westlands: "Offices, malls and nightlife. Strong on evenings and weekends.",
  Karen: "Residential and shopping centres. Fewer people, higher household income.",
  Kilimani: "Apartments and cafes. Steady daytime and early evening traffic.",
  "Mombasa Rd": "Industrial and airport traffic. Long drives, heavy commuter flow.",
  Eastlands: "Dense neighbourhoods and markets. The widest everyday reach.",
}

/** How budget use compares with how much of the flight has passed. */
export function spendPace(row: { budgetUsed: number | null; flightElapsed: number | null }): {
  tone: StatusTone
  label: string
} {
  if (row.budgetUsed === null || row.flightElapsed === null) return { tone: "neutral", label: "No budget" }
  const gap = row.budgetUsed - row.flightElapsed
  if (gap > 0.1) return { tone: "warning", label: "Spending ahead" }
  if (gap < -0.1) return { tone: "warning", label: "Spending behind" }
  return { tone: "good", label: "On pace" }
}
