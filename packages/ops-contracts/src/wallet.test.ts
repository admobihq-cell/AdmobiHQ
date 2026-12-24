import { describe, expect, it } from "vitest"

import type { FinanceSummaryDto } from "./analytics"
import { cleanKes, groupKes, kesValue, moneyBreakdown, topUpProblem, topUpSuggestions } from "./wallet"

const summary = (o: object) =>
  ({
    availableKes: 0,
    balanceKes: 0,
    committedKes: 0,
    lifetime: { paidInKes: 0, refundedKes: 0, spentKes: 0, adjustmentsKes: 0 },
    funding: { nextChargeKes: null },
    ...o,
  }) as unknown as FinanceSummaryDto

describe("wallet amounts", () => {
  it("reads what the person meant", () => {
    expect(cleanKes("10,000.50", false)).toBe("10000")
    expect(cleanKes("10,000.505", true)).toBe("10000.50")
    expect(groupKes("1234567.5")).toBe("1,234,567.5")
    expect(kesValue("")).toBeNaN()
  })

  it("suggests the shortfall first, then the next charge, then presets", () => {
    expect(topUpSuggestions(summary({ availableKes: -1200.4 }))[0]).toEqual({ amount: 1201, label: "Covers the shortfall" })
    expect(topUpSuggestions(summary({ availableKes: 100, funding: { nextChargeKes: 600 } }))[0]!.amount).toBe(500)
    expect(topUpSuggestions(undefined).map((s) => s.amount)).toEqual([5000, 10000, 25000, 50000])
  })

  it("holds the limits", () => {
    expect(topUpProblem(2)).toMatch(/smallest/)
    expect(topUpProblem(1_000_001)).toMatch(/most/)
    expect(topUpProblem(3)).toBeNull()
    expect(topUpProblem(Number.NaN)).toBeNull()
  })

  it("adds up to the balance, then to what's available", () => {
    const rows = moneyBreakdown(
      summary({
        balanceKes: 170,
        committedKes: 50,
        availableKes: 120,
        lifetime: { paidInKes: 300, refundedKes: 40, spentKes: 100, adjustmentsKes: 10 },
      }),
    )
    const at = rows.findIndex((r) => r.label === "Balance")
    expect(rows.slice(0, at).reduce((s, r) => s + r.value, 0)).toBe(rows[at]!.value)
    expect(rows[at]!.value + rows[at + 1]!.value).toBe(rows[at + 2]!.value)
  })
})
