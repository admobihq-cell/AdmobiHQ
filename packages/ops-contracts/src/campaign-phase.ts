import type { CampaignFlightPhase } from "./enums"

function formatDay(year: number, month1: number, day: number): string {
  return `${year}-${String(month1).padStart(2, "0")}-${String(day).padStart(2, "0")}`
}

/**
 * `YYYY-MM-DD` from a Postgres `DATE` column.
 *
 * Date columns come back pinned to UTC midnight, so the UTC getters are the
 * correct readers — `getFullYear()` and friends would shift the day for anyone
 * west of UTC.
 */
export function toDayIso(date: Date): string {
  return formatDay(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
}

/** Today's calendar date where the server is standing. Distinct from toDayIso:
 * a wall-clock "now" carries a real time of day, so it must be read with the
 * LOCAL getters to name the right day. */
function todayIso(now: Date): string {
  return formatDay(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

/**
 * Where a campaign sits in its flight, derived rather than stored.
 *
 * A persisted "live" would go stale the moment a date passed and would need a
 * cron to repair it; computing it on read is always correct and costs nothing.
 * Only approved campaigns have a flight at all — a submitted or rejected one
 * is "unscheduled" no matter what dates it carries, because nothing has been
 * agreed to run.
 *
 * This lives in contracts rather than beside the API's other DTO mappers
 * because there are two readers: apps/api serves the DTO over HTTP, and
 * apps/ops derives the same phase from its own Prisma query when it renders
 * the campaigns table server-side. Two copies would drift.
 *
 * `today` is injectable so tests don't depend on the wall clock.
 */
export function campaignFlightPhase(
  status: string,
  startsOn: Date | null,
  endsOn: Date | null,
  today: Date = new Date(),
): CampaignFlightPhase {
  if (status !== "approved") return "unscheduled"
  if (!startsOn || !endsOn) return "unscheduled"

  // Day strings compare correctly with < and >, so no date arithmetic is
  // needed. Kenya is UTC+3 year-round with no DST, so a single market can use
  // the server's day boundary; pass a tz through here if a second one lands.
  const now = todayIso(today)
  if (now < toDayIso(startsOn)) return "scheduled"
  if (now > toDayIso(endsOn)) return "completed"
  return "live"
}

/**
 * Whether the advertiser can withdraw (cancel) a campaign themselves. Nothing has run yet in
 * any of these, so the whole unspent budget goes back to their available balance:
 * - in review (`submitted`) or sent back for changes (`changes_requested`), at any date
 * - `approved`, until its first flight day (Nairobi calendar, like the spend job)
 * A live or finished flight can't be withdrawn here; ops handles that.
 * Drafts are deleted instead, and rejected or cancelled ones hold nothing.
 */
export function canWithdrawCampaign(
  campaign: { status: string; starts_on: string | null },
  nairobiToday: string,
): boolean {
  if (campaign.status === "submitted" || campaign.status === "changes_requested") return true
  if (campaign.status !== "approved") return false
  return campaign.starts_on == null || campaign.starts_on > nairobiToday
}

/** Board columns, in display order. Derived from status + flight phase, never stored. */
export const CAMPAIGN_STAGES = [
  "draft",
  "in_review",
  "needs_changes",
  "scheduled",
  "live",
  "completed",
  "closed",
] as const
export type CampaignStage = (typeof CAMPAIGN_STAGES)[number]

export const CAMPAIGN_STAGE_LABELS: Record<CampaignStage, string> = {
  draft: "Draft",
  in_review: "In review",
  needs_changes: "Needs changes",
  scheduled: "Scheduled",
  live: "Live",
  completed: "Completed",
  closed: "Closed",
}

/**
 * Which board column a campaign sits in. `rejected` shares Needs changes with
 * `changes_requested` because both are in EDITABLE_STATUSES (the advertiser can
 * edit and resubmit). An approved campaign with no dates is agreed but has no
 * flight yet, so it waits in Scheduled. An unknown status lands in Closed
 * rather than vanishing from the board.
 */
export function campaignStage(status: string, flightPhase: CampaignFlightPhase): CampaignStage {
  switch (status) {
    case "draft":
      return "draft"
    case "submitted":
      return "in_review"
    case "changes_requested":
    case "rejected":
      return "needs_changes"
    case "approved":
      return flightPhase === "live" || flightPhase === "completed" ? flightPhase : "scheduled"
    default:
      return "closed"
  }
}

export type StageColumn<T> = { stage: CampaignStage; total: number; items: T[] }

/** Every stage, in order, keeping input order within a column. `total` is uncapped. */
export function groupByStage<T>(
  items: T[],
  stageOf: (item: T) => CampaignStage,
  cap = Infinity,
): StageColumn<T>[] {
  const columns = CAMPAIGN_STAGES.map((stage) => ({ stage, total: 0, items: [] as T[] }))
  const byStage = new Map(columns.map((c) => [c.stage, c]))
  for (const item of items) {
    const column = byStage.get(stageOf(item))!
    column.total++
    if (column.items.length < cap) column.items.push(item)
  }
  return columns
}

const filled = (value: string | null) => !!value?.trim()

/** How much of a draft brief is filled in: name, market, format, budget, dates, ≥1 creative. */
/** The parts of a brief a draft can be missing, in the order the wizard asks for them. */
export type BriefField = "name" | "market" | "format" | "budget" | "dates" | "creative"

export function briefCompleteness(c: {
  name: string
  market: string | null
  format: string
  budget_kes: string | null
  starts_on: string | null
  ends_on: string | null
  creative_count: number
}): { filled: number; total: 6; missing: BriefField[] } {
  const checks: [BriefField, boolean][] = [
    ["name", filled(c.name)],
    ["market", filled(c.market)],
    ["format", filled(c.format)],
    ["budget", filled(c.budget_kes)],
    ["dates", filled(c.starts_on) && filled(c.ends_on)],
    ["creative", c.creative_count >= 1],
  ]
  const missing = checks.filter(([, ok]) => !ok).map(([field]) => field)
  return { filled: 6 - missing.length, total: 6, missing }
}
