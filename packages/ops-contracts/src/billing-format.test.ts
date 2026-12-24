import { describe, expect, it } from "vitest"

import type { FinanceSummaryDto } from "./analytics"
import { fundingCopy } from "./billing-format"
import { formatKes } from "./format"

const now = new Date("2026-11-11T09:00:00Z")
const summary = (
  funding: Partial<FinanceSummaryDto["funding"]>,
  availableKes: number | null = null,
  committedKes = 1000,
) => ({ availableKes, committedKes, funding: { runwayDays: null, ...funding } }) as FinanceSummaryDto

describe("fundingCopy", () => {
  it("asks an org with no ledger to top up, never calls it short", () => {
    expect(fundingCopy(summary({ level: "untracked" }), now).headline).toBe("Top up to start running campaigns")
  })

  it("says how much is missing", () => {
    expect(fundingCopy(summary({ level: "short" }, -400), now).headline).toBe(
      `Your active budgets need ${formatKes(400)} more than you have`,
    )
    expect(fundingCopy(summary({ level: "short" }, -400, 0), now).headline).toBe(
      `Your balance is ${formatKes(400)} below zero`,
    )
  })

  it("projects a run-out date only from real spending", () => {
    expect(fundingCopy(summary({ level: "healthy" }, 5000), now).detail).toBe(
      "There is no recent spending to project a run-out date from.",
    )
    expect(fundingCopy(summary({ level: "low", runwayDays: 3 }, 5000), now).headline).toBe(
      "Your funds run out around 14 Nov",
    )
    expect(fundingCopy(summary({ level: "healthy", runwayDays: 33 }, 5000), now).headline).toBe(
      "You're covered until about 14 Dec",
    )
  })
})
