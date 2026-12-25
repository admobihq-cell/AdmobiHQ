"use client"

import { formatKes, formatKesPrecise, type BookingPreview } from "@workspace/ops-contracts"

import { Button } from "@workspace/ui/components/button"

const num = (n: number) => n.toLocaleString("en-KE")

/** What the typed budget buys, or why it can't be booked and the budget that can. */
export function BudgetResult({
  preview,
  bikesOnly,
  bikes,
  budgetKes,
  budgetLocked,
  availabilityFailed,
  onUseBudget,
}: {
  preview: BookingPreview | null
  bikesOnly: boolean
  bikes: number
  budgetKes: number
  budgetLocked: boolean
  availabilityFailed: boolean
  onUseBudget: (kes: number) => void
}) {
  if (!preview) {
    return (
      <p className="rounded-lg border bg-card px-4 py-4 text-sm text-muted-foreground">
        Pick your dates and areas and enter a budget to see what it buys.
      </p>
    )
  }
  const { days, plays, areas, bikesKes, refusal } = preview
  if (refusal?.reason === "too_long") {
    return (
      <p role="status" className="rounded-lg border bg-card px-4 py-4 text-sm">
        That flight is too long to book in one go. Keep it to one year or less.
      </p>
    )
  }
  const bikesCost = Math.ceil(bikesKes)
  const suggestion = bikesOnly
    ? budgetKes < bikesKes ? bikesCost : null
    : refusal?.reason === "no_space" && refusal.maxBudgetKes > 0 ? refusal.maxBudgetKes : null

  return (
    <section aria-live="polite" aria-label="What this budget buys" className="rounded-lg border bg-card p-4">
      {bikesOnly ? (
        <>
          <p className="text-2xl font-semibold tabular-nums">{num(bikes)} {bikes === 1 ? "bike" : "bikes"}</p>
          <p className="text-sm text-muted-foreground">
            for {days} {days === 1 ? "day" : "days"} costs {formatKes(bikesKes)}.
            {budgetKes < bikesKes ? " Your budget is less than that." : ""}
          </p>
        </>
      ) : refusal ? (
        <>
          <p className="font-semibold">
            {refusal.reason === "too_small" ? "This budget is too small to buy a play" : "Not enough space is free"}
          </p>
          <p className="text-sm text-muted-foreground">
            {refusal.reason === "too_small"
              ? bikesKes > 0
                ? `The bikes take ${formatKes(bikesKes)}. Raise the budget or choose fewer bikes.`
                : "Raise the budget, or choose a shorter ad."
              : refusal.maxBudgetKes > 0
                ? `Up to ${formatKes(refusal.maxBudgetKes)} fits these areas, times and dates. You can also add an area, a time of day or more days.`
                : "These areas, times and dates are fully booked. Try other ones."}
          </p>
        </>
      ) : (
        <>
          <p className="text-2xl font-semibold tabular-nums">{num(plays)} plays</p>
          <p className="text-sm text-muted-foreground">
            About {num(Math.round(plays / days))} a day for {days} {days === 1 ? "day" : "days"}, on every Admobi screen
            that passes through your areas at the times you picked.
          </p>
          <dl className="mt-3 space-y-1.5 border-t pt-3 text-sm">
            {areas.map((a) => (
              <div key={a.market} className="flex items-baseline justify-between gap-4">
                <dt>
                  {a.market} <span className="text-muted-foreground">{formatKesPrecise(a.pricePerPlay)} a play</span>
                </dt>
                <dd className="tabular-nums">{num(a.plays)} plays</dd>
              </div>
            ))}
            {bikesKes > 0 ? (
              <div className="flex items-baseline justify-between gap-4">
                <dt>{num(bikes)} {bikes === 1 ? "bike" : "bikes"}</dt>
                <dd className="tabular-nums">{formatKes(bikesKes)}</dd>
              </div>
            ) : null}
          </dl>
        </>
      )}
      {suggestion != null && !budgetLocked ? (
        <Button type="button" size="sm" className="mt-3" onClick={() => onUseBudget(suggestion)}>
          Use {formatKes(suggestion)}
        </Button>
      ) : null}
      {availabilityFailed ? (
        <p className="mt-3 text-xs text-muted-foreground">
          We couldn&apos;t check what&apos;s free right now. We&apos;ll check again when you submit.
        </p>
      ) : null}
    </section>
  )
}
