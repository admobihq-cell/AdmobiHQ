/** Display and validation rules for case studies, shared by the CMS collection and the pages. */

export type Impressions = { low?: number | null; likely?: number | null; high?: number | null } | null | undefined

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

export function formatCheckedOn(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Nairobi",
  })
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
