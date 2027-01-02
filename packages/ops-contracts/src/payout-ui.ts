/**
 * The wording and checks around sending driver payouts, shared by ops web and ops-mobile. Disburse moves
 * real money out of the Paystack balance, so the receipt title and the "is there enough?" rule are
 * defined once, here, and tested.
 */

/** Payouts that can be sent: new ones, and a retry of one that failed or that Paystack sent back. */
export const canSendPayout = (status: string): boolean => status === "pending" || status === "failed" || status === "reversed"

/** An amount can change until the payout is on its way. */
export const isPayoutEditable = (status: string | undefined): boolean => status === undefined || status === "pending"

type RunRow = { driverProfileId: number; payout: { amountKes: number; status: string } | null }
type Amounts = Record<number, string>

/** The amounts as saved, the way they stand in the boxes of a payout run. */
export const savedAmounts = (rows: readonly RunRow[]): Amounts =>
  Object.fromEntries(rows.map((r) => [r.driverProfileId, r.payout ? String(r.payout.amountKes) : ""]))

/**
 * The boxes after the run is read again. Only what someone typed since `before` was loaded stays; every other box shows what is
 * saved now, so an amount a colleague changed is neither hidden nor saved over.
 */
export function mergeAmounts(shown: Amounts, before: Amounts, rows: readonly RunRow[]): Amounts {
  const now = savedAmounts(rows)
  for (const { driverProfileId: id, payout } of rows) {
    const typed = shown[id]
    if (typed !== undefined && typed !== (before[id] ?? "") && isPayoutEditable(payout?.status)) now[id] = typed
  }
  return now
}

/** What a save sends: amounts above zero that differ from the rows as loaded. Sending the rest would put an old amount back over a colleague's. */
export function changedAmounts(shown: Amounts, rows: readonly RunRow[]): { driverProfileId: number; amountKes: number }[] {
  return rows
    .map((r) => ({ driverProfileId: r.driverProfileId, amountKes: Number(shown[r.driverProfileId]), payout: r.payout }))
    .filter((r) => isPayoutEditable(r.payout?.status) && r.amountKes > 0 && r.amountKes !== r.payout?.amountKes)
    .map(({ driverProfileId, amountKes }) => ({ driverProfileId, amountKes }))
}

/**
 * Which of the drivers filled in can be sent to straight after saving: `ready`. Any whose saved amount isn't the one that
 * was on screen come back in `different`, and then nothing is sent: a colleague may have changed it since.
 */
export function payoutsToSend<R extends RunRow & { hold?: unknown }>(saved: readonly R[], shown: Record<number, number>): { ready: R[]; different: R[] } {
  const ready = saved.filter((r) => r.payout && !r.hold && canSendPayout(r.payout.status) && shown[r.driverProfileId]! > 0)
  return { ready, different: ready.filter((r) => r.payout!.amountKes !== shown[r.driverProfileId]) }
}

export const NOTHING_TO_SEND = "Nothing here can be sent: it wasn't saved, or the driver's payouts are on hold."
export const amountsDiffer = (names: readonly string[]): string =>
  `The saved amount isn't the one you had here for ${names.join(", ")}. Check it above before you send.`

export type DisburseBatchItem = { id: number; name: string; amountKes: number; feeKes: number }

export type DisburseOutcome = {
  /** Rows the API accepted: these are the ones that moved money. */
  sent: DisburseBatchItem[]
  /** Rows the API refused, with its reason. No money moved for these. */
  skipped: { name: string; reason: string; amountKes: number }[]
  totalKes: number
  feesKes: number
}

/** Splits a batch by the API's answer. Totals count only what was sent. */
export function settleDisburse(
  batch: readonly DisburseBatchItem[],
  result: { skipped: readonly { id: number; reason: string }[] },
): DisburseOutcome {
  const reasons = new Map(result.skipped.map((s) => [s.id, s.reason]))
  const sent = batch.filter((b) => !reasons.has(b.id))
  const skipped = batch.filter((b) => reasons.has(b.id)).map((b) => ({ name: b.name, reason: reasons.get(b.id)!, amountKes: b.amountKes }))
  return {
    sent,
    skipped,
    totalKes: sent.reduce((sum, r) => sum + r.amountKes, 0),
    feesKes: sent.reduce((sum, r) => sum + r.feeKes, 0),
  }
}

/** Never "Payouts sent" unless every row went; "Nothing was sent" when no money moved at all. */
export function disburseReceiptTitle(outcome: { sent: readonly unknown[]; skipped: readonly unknown[] }): string {
  if (outcome.sent.length === 0) return "Nothing was sent"
  return outcome.skipped.length > 0 ? "Some payouts weren’t sent" : "Payouts sent"
}

export type BalanceCheck =
  | { state: "ok"; requiredKes: number }
  | { state: "short"; requiredKes: number; shortByKes: number }
  | { state: "unavailable"; requiredKes: number }

/**
 * Whether the live Paystack balance covers the payouts plus their estimated fees. An unreadable balance
 * (`null`) pauses sending rather than guessing; a balance of exactly the requirement is enough.
 */
export function disburseBalanceCheck(balanceKes: number | null, totalKes: number, feesKes: number): BalanceCheck {
  const requiredKes = totalKes + feesKes
  if (balanceKes === null) return { state: "unavailable", requiredKes }
  if (balanceKes < requiredKes) return { state: "short", requiredKes, shortByKes: requiredKes - balanceKes }
  return { state: "ok", requiredKes }
}

/** The `{ balanceKes, requiredKes }` the API sends with a 402 when the balance is too low, or null. */
export function parseBalanceShortBody(body: unknown): { balanceKes: number; requiredKes: number } | null {
  if (typeof body !== "object" || body === null) return null
  const { balanceKes, requiredKes } = body as Record<string, unknown>
  return typeof balanceKes === "number" &&
    Number.isFinite(balanceKes) &&
    typeof requiredKes === "number" &&
    Number.isFinite(requiredKes)
    ? { balanceKes, requiredKes }
    : null
}

/** Paystack Kenya transfer fees, for the confirmation and the balance check. */
export function estimateTransferFeeKes(method: "mpesa" | "bank", amountKes: number): number {
  if (method === "mpesa") return amountKes <= 1500 ? 20 : amountKes <= 20000 ? 40 : 60
  return amountKes <= 10000 ? 80 : amountKes <= 50000 ? 120 : 140
}

/**
 * Whether money may have moved even though the request failed. A refusal (4xx) moved nothing. No answer
 * at all (`null`), a timeout or a server error says nothing either way, so nobody should be told to
 * simply try again: a refund sent twice is paid twice.
 */
export function moneyOutcomeUnknown(status: number | null): boolean {
  return status === null || status === 408 || status >= 500
}

/**
 * What to say after a refund request is answered. It can be split over several payments, and Paystack
 * can refuse or not confirm some of them. An older API sends only `refundIds`.
 */
export function refundOutcome(r: { refundIds: readonly number[]; rejected?: number; unconfirmed?: number }): { ok: boolean; title: string } {
  const total = r.refundIds.length
  const rejected = r.rejected ?? 0
  const unconfirmed = r.unconfirmed ?? 0
  if (rejected === total && total > 0) return { ok: false, title: "Paystack refused the refund. No money was sent, and the credit is back in the balance." }
  if (rejected + unconfirmed > 0) {
    const parts = [
      rejected > 0 ? `${rejected} refused and put back in the balance` : null,
      unconfirmed > 0 ? `${unconfirmed} not confirmed yet, so check the ledger before sending it again` : null,
    ].filter(Boolean)
    return { ok: false, title: `Not all of the refund went out. Of ${total} payment${total === 1 ? "" : "s"}: ${parts.join("; ")}.` }
  }
  return { ok: true, title: `Refund sent to Paystack (${total} payment${total === 1 ? "" : "s"})` }
}

/** "2026-12" plus one month is "2027-01"; negative steps go back. Months are `YYYY-MM`. */
export function shiftMonth(month: string, by: number): string {
  const year = Number(month.slice(0, 4))
  const index = Number(month.slice(5, 7)) - 1 + by
  const y = year + Math.floor(index / 12)
  const m = ((index % 12) + 12) % 12
  return `${y}-${String(m + 1).padStart(2, "0")}`
}
