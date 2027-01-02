import { AD_FORMATS, DATE_RANGE_KEYS } from "./enums"
import { DAYPARTS, REPORT_MARKETS, resolveReportRange } from "./analytics"
import { formatLabel } from "./format"
import type { ListFilters } from "./ops-lists"
import { unknownViewFilters } from "./saved-views"

/** The tabs of the advertiser's Reports page. */
export const REPORT_TABS = ["overview", "delivery", "audience", "spend", "campaigns"] as const

const VALUES: Record<string, readonly string[]> = {
  tab: REPORT_TABS,
  range: DATE_RANGE_KEYS,
  market: REPORT_MARKETS,
  format: AD_FORMATS,
  daypart: DAYPARTS,
}

function datesWork(from: string | undefined, to: string | undefined): boolean {
  try {
    resolveReportRange({ from, to }, new Date())
    return true
  } catch {
    return false
  }
}

/**
 * Splits a Reports address or saved view into what still works and the names of what doesn't: the API refuses
 * the whole report over one unknown value. `campaignIds` are the current organization's: views belong to a
 * person, who can be in several. Null while they aren't known, and then the campaign is left for the API to check.
 */
export function readReportView(
  input: Record<string, string>,
  campaignIds: readonly number[] | null,
): { query: ListFilters; dropped: string[] } {
  const dropped = unknownViewFilters("customer", "reports", input)
  const query: ListFilters = {}
  for (const [name, allowed] of Object.entries(VALUES)) {
    const value = input[name]
    if (!value) continue
    if (allowed.includes(value)) query[name] = value
    else dropped.push(name)
  }
  const { from, to, campaign } = input
  if (from || to) {
    if (datesWork(from, to)) {
      delete query.range
      Object.assign(query, { from, to })
    } else dropped.push("dates")
  }
  if (campaign) {
    if (/^[1-9]\d{0,9}$/.test(campaign) && (!campaignIds || campaignIds.includes(Number(campaign)))) query.campaign = campaign
    else dropped.push("campaign")
  }
  return { query, dropped }
}

const NAMES: Record<string, string> = { tab: "Tab", range: "Dates", dates: "Dates", market: "Market", format: "Format", daypart: "Time of day" }

/** What to tell the person about `dropped`, or null. */
export function reportDroppedNote(dropped: readonly string[]): string | null {
  const others = dropped.filter((name) => name !== "campaign").map((name) => NAMES[name] ?? formatLabel(name))
  const said = [
    dropped.includes("campaign") ? "The campaign chosen here isn't in this organization, so it was left out and you're seeing every campaign." : null,
    others.length > 0 ? `These choices no longer work here and were left out: ${others.join(", ")}.` : null,
  ].filter(Boolean)
  return said.length > 0 ? said.join(" ") : null
}
