export { billingPillProps } from "@workspace/ops-contracts/billing-format"

const dayFormat = new Intl.DateTimeFormat("en-KE", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })

/** "21 Nov 2026" from a plain YYYY-MM-DD day (no timezone shift). */
export function formatDay(isoDay: string): string {
  return dayFormat.format(new Date(`${isoDay}T00:00:00Z`))
}
