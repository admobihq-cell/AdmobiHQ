import { dayFill, daysInRange, type AreaFillCell, type OpsCalendarCampaign } from "@workspace/ops-contracts"

export type CalendarView = "month" | "week" | "day"

export type DaySummary = {
  day: string
  /** Of the space that has screen hours set; null when none does. */
  share: number | null
  oversold: boolean
  campaigns: number
}

const utc = (day: string) => new Date(`${day}T00:00:00Z`)
const iso = (date: Date) => date.toISOString().slice(0, 10)

export const addDay = (day: string, by: number) => iso(new Date(utc(day).getTime() + by * 86_400_000))

/** 0 is Monday. */
export const weekdayIndex = (day: string) => (utc(day).getUTCDay() + 6) % 7

/** The first and last day on screen. */
export function calendarRange(view: CalendarView, day: string): { from: string; to: string } {
  if (view === "day") return { from: day, to: day }
  if (view === "week") {
    const from = addDay(day, -weekdayIndex(day))
    return { from, to: addDay(from, 6) }
  }
  const date = utc(day)
  return { from: `${day.slice(0, 7)}-01`, to: iso(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0))) }
}

/** The day to go to for the next or previous month, week or day. A month lands on its 1st, so none is skipped. */
export function stepDay(view: CalendarView, day: string, by: 1 | -1): string {
  if (view !== "month") return addDay(day, view === "week" ? 7 * by : by)
  const date = utc(day)
  return iso(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + by, 1)))
}

/** How full each day is, and how many campaigns run on it. */
export function daySummaries(from: string, to: string, fill: AreaFillCell[], campaigns: OpsCalendarCampaign[]): DaySummary[] {
  const byDay = new Map<string, AreaFillCell[]>()
  for (const cell of fill) {
    const cells = byDay.get(cell.day)
    if (cells) cells.push(cell)
    else byDay.set(cell.day, [cell])
  }
  return daysInRange(from, to).map((day) => {
    const { share, oversold } = dayFill(byDay.get(day) ?? [])
    return { day, share, oversold, campaigns: campaigns.filter((c) => c.starts_on <= day && c.ends_on >= day).length }
  })
}

/** "40%", "Full" or "Over"; null when nothing limits sales that day. Never rounds up to full. */
export function fillLabel({ share, oversold }: Pick<DaySummary, "share" | "oversold">): string | null {
  if (oversold) return "Over"
  if (share === null) return null
  return share >= 1 ? "Full" : `${Math.min(99, Math.round(share * 100))}%`
}
