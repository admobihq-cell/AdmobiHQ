import { describe, expect, it } from "vitest"

import { flightLabel, flightOf } from "./campaign-flight"

describe("flightLabel", () => {
  it.each([
    ["2026-11-07", "Starts in 3 days"],
    ["2026-11-09", "Starts tomorrow"],
    ["2026-11-10", "Day 1 of 14"],
    ["2026-11-15", "Day 6 of 14"],
    ["2026-11-23", "Day 14 of 14"],
    ["2026-11-24", "Ended yesterday"],
  ])("on %s reads %s", (today, label) => {
    expect(flightLabel(flightOf("2026-11-10", "2026-11-23", today))).toBe(label)
  })

  it("is not scheduled without both dates", () => {
    expect(flightLabel(flightOf(null, "2026-11-23"))).toBe("Not scheduled")
  })
})
