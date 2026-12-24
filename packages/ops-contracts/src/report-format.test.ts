import { describe, expect, it } from "vitest"

import { spendPace } from "./report-format"

describe("spendPace", () => {
  it("flags spend more than 10 points ahead of or behind the flight", () => {
    expect(spendPace({ budgetUsed: 0.7, flightElapsed: 0.5 }).label).toBe("Spending ahead")
    expect(spendPace({ budgetUsed: 0.3, flightElapsed: 0.5 }).label).toBe("Spending behind")
    expect(spendPace({ budgetUsed: 0.55, flightElapsed: 0.5 }).label).toBe("On pace")
    expect(spendPace({ budgetUsed: null, flightElapsed: 0.5 }).label).toBe("No budget")
  })
})
