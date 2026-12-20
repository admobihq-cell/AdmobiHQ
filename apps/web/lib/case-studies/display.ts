/** Display and validation rules for case studies, shared by the CMS collection and the pages. */

export type Impressions = { low?: number | null; likely?: number | null; high?: number | null } | null | undefined

export type CaseStudyStats = {
  playsCounted: number
  screenHours?: number | null
  impressions?: Impressions
  zones?: { zone: string; plays: number }[] | null
  markets: string
}

export type StatTile = { value: string; label: string; badge?: "counted" | "estimated"; range?: string }

export const FORMAT_LABELS: Record<"taxi_top" | "delivery_bike" | "both", string> = {
  taxi_top: "Taxi-top LED",
  delivery_bike: "Delivery bike",
  both: "Taxi-top LED + delivery bike",
}

export const INDUSTRY_OPTIONS: { label: string; value: string }[] = [
  { label: "Retail", value: "retail" },
  { label: "FMCG", value: "fmcg" },
  { label: "Finance", value: "finance" },
  { label: "Telecom", value: "telecom" },
  { label: "Beauty", value: "beauty" },
  { label: "Events", value: "events" },
  { label: "Government/NGO", value: "government_ngo" },
  { label: "Other", value: "other" },
]

const count = (n: number) => n.toLocaleString("en-KE")
const isSet = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n)

export function hasImpressions(i: Impressions): i is { low: number; likely: number; high: number } {
  return Boolean(i) && isSet(i!.low) && isSet(i!.likely) && isSet(i!.high)
}

export function validateImpressions(value: Impressions): true | string {
  const filled = [value?.low, value?.likely, value?.high].filter(isSet).length
  if (filled === 0) return true
  if (filled < 3) return "Fill in low, likely and high, or leave all three blank."
  return value!.low! <= value!.likely! && value!.likely! <= value!.high! ? true : "Low must be ≤ likely ≤ high."
}

/** Calendar day in Nairobi, as a day count: dates picked in the CMS are stored as UTC instants. */
function nairobiDay(iso: string): number {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00+03:00` : iso)
  return Math.floor((d.getTime() + 3 * 3_600_000) / 86_400_000)
}

export function validateFlightEnd(end: string | null | undefined, start: string | null | undefined): true | string {
  // A custom validate replaces Payload's built-in one, required check included.
  if (!end) return "Add the flight end date."
  if (!start) return true
  return nairobiDay(end) < nairobiDay(start) ? "Flight end can't be before flight start." : true
}

export function flightDays(start: string, end: string): number {
  return nairobiDay(end) - nairobiDay(start) + 1
}

export function flightWeeksLabel(start: string, end: string): string {
  const days = flightDays(start, end)
  if (days < 7) return `${days} day${days === 1 ? "" : "s"}`
  const weeks = Math.round(days / 7)
  return `${weeks} week${weeks === 1 ? "" : "s"}`
}

export function formatCheckedOn(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Nairobi",
  })
}

export function clientLine(brandName: string | null | undefined, descriptor: string): string {
  return brandName?.trim() ? `${brandName.trim()} · ${descriptor}` : descriptor
}

const playsTile = (s: CaseStudyStats): StatTile => ({ value: count(s.playsCounted), label: "plays", badge: "counted" })

function impressionsTile(s: CaseStudyStats): StatTile | null {
  if (!hasImpressions(s.impressions)) return null
  const { low, likely, high } = s.impressions
  return { value: count(likely), label: "impressions", badge: "estimated", range: `${count(low)} to ${count(high)}` }
}

const hoursTile = (s: CaseStudyStats): StatTile | null =>
  isSet(s.screenHours) ? { value: count(s.screenHours), label: "hours on screen", badge: "counted" } : null

function placeTile(s: CaseStudyStats): StatTile {
  const zones = s.zones?.length ?? 0
  return zones
    ? { value: count(zones), label: zones === 1 ? "zone covered" : "zones covered" }
    : { value: s.markets, label: "markets" }
}

/** The index band: plays; then impressions, else hours; then zones, else markets. */
export function bandTiles(s: CaseStudyStats): StatTile[] {
  return [playsTile(s), impressionsTile(s) ?? hoursTile(s), placeTile(s)].filter((t): t is StatTile => t !== null)
}

/** "1.2M" for estimates in the hundreds of thousands and up; smaller figures stay whole. */
export function compactCount(n: number): string {
  if (n < 100_000) return count(n)
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n)
}

export type ZoneShare = { zone: string; plays: number; share: number; percent: string }

/** Each zone's share of all zone plays, for the route line on the story page. */
export function zoneShares(zones: { zone: string; plays: number }[]): ZoneShare[] {
  const total = zones.reduce((sum, z) => sum + z.plays, 0)
  return zones.map(({ zone, plays }) => {
    const share = total > 0 ? plays / total : 0
    return { zone, plays, share, percent: `${Math.round(share * 100)}%` }
  })
}
