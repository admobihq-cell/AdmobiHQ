import type { FinanceSummaryDto } from "./analytics"
import { formatKes } from "./format"

/** The advertiser wallet's rules for amounts, shared by the web app and the phone app. */

export const TOP_UP_MIN_KES = 3
export const TOP_UP_MAX_KES = 1_000_000
const PRESETS = [5_000, 10_000, 25_000, 50_000]

export type TopUpSuggestion = { amount: number; label: string }

/** What this account actually needs first (a shortfall, then the next charge), then round presets. */
export function topUpSuggestions(summary: FinanceSummaryDto | undefined): TopUpSuggestion[] {
  const out: TopUpSuggestion[] = []
  const fit = (n: number) => Math.min(TOP_UP_MAX_KES, Math.max(TOP_UP_MIN_KES, Math.ceil(n)))
  const available = summary?.availableKes ?? null
  if (available !== null && available < 0) out.push({ amount: fit(-available), label: "Covers the shortfall" })
  const next = summary?.funding.nextChargeKes ?? null
  if (out.length === 0 && next !== null && next > (available ?? 0)) {
    out.push({ amount: fit(next - Math.max(0, available ?? 0)), label: "Covers the next charge" })
  }
  for (const amount of PRESETS) {
    if (out.length >= 4) break
    if (!out.some((s) => s.amount === amount)) out.push({ amount, label: "" })
  }
  return out
}

/** Why an amount can't be topped up, or null. NaN (an empty field) isn't a problem yet. */
export function topUpProblem(value: number): string | null {
  if (!Number.isFinite(value)) return null
  if (value < TOP_UP_MIN_KES) return `The smallest top-up is ${formatKes(TOP_UP_MIN_KES)}.`
  if (value > TOP_UP_MAX_KES) {
    return `The most you can top up at once is ${formatKes(TOP_UP_MAX_KES)}. For more, ask your account manager about a bank transfer.`
  }
  return null
}

const MAX_WHOLE_DIGITS = 9

/**
 * What the person meant, as a plain number string: digits, plus at most one point and two
 * decimals when `decimals`. Commas, spaces, letters and a second point are dropped, so a typed
 * comma is simply ignored. Without decimals everything from the first point on is dropped
 * ("10000.50" → "10000", never "1000050").
 */
export function cleanKes(raw: string, decimals: boolean): string {
  const [whole = "", ...rest] = raw.replace(/[^0-9.]/g, "").split(".")
  const int = whole.replace(/^0+(?=\d)/, "").slice(0, MAX_WHOLE_DIGITS)
  if (!decimals || rest.length === 0) return int
  return `${int || "0"}.${rest.join("").slice(0, 2)}`
}

/** "10000.5" → "10,000.5". */
export function groupKes(clean: string): string {
  const [whole = "", fraction] = clean.split(".")
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")
  return fraction === undefined ? grouped : `${grouped}.${fraction}`
}

/** Clean string → number; "" → NaN so an empty field is never a valid amount. */
export const kesValue = (clean: string) => (clean === "" ? Number.NaN : Number(clean))

export type MoneyRow = { label: string; note: string; value: number; total?: boolean }

/**
 * Every shilling since the account opened, as a running sum: what came in, what went back out,
 * what campaigns used, then what's held. It adds up exactly to Available, so a surprising
 * balance (a negative one, say) explains itself.
 */
export function moneyBreakdown(summary: FinanceSummaryDto): MoneyRow[] {
  const { paidInKes, refundedKes, spentKes, adjustmentsKes } = summary.lifetime
  return [
    { label: "Paid in", note: "Top-ups and campaign payments", value: paidInKes },
    ...(refundedKes ? [{ label: "Refunded to you", note: "Sent back to M-Pesa or card", value: -refundedKes }] : []),
    { label: "Spent on campaigns", note: "Charged as your flights ran", value: -spentKes },
    ...(adjustmentsKes ? [{ label: "Adjustments", note: "Corrections and failed refunds returned", value: adjustmentsKes }] : []),
    { label: "Balance", note: "What's in your account", value: summary.balanceKes, total: true },
    { label: "Held for campaigns", note: "Unspent budget of submitted, approved and live campaigns", value: -summary.committedKes },
    { label: "Available", note: "Yours to use on a new campaign or refund", value: summary.availableKes ?? summary.balanceKes, total: true },
  ]
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** "2026-11" → "Nov 26". */
export function monthLabel(month: string): string {
  const [year, m] = month.split("-")
  return `${MONTHS[Number(m) - 1] ?? month} ${String(year).slice(2)}`
}

export const PAYMENT_CHANNELS: Record<string, string> = {
  mobile_money: "M-Pesa",
  card: "Card",
  bank: "Bank",
  bank_transfer: "Bank transfer",
}
