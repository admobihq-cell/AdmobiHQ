import { describe, expect, it } from "vitest"

import { leader, overlayPrevious, topCell, versus } from "./report-takeaways"

describe("report takeaways", () => {
  it("names the leader and its share, or nothing", () => {
    expect(leader([])).toBeUndefined()
    expect(leader([{ name: "A", value: 1 }, { name: "B", value: 3 }])).toEqual({ name: "B", value: 3, share: 0.75 })
  })

  it("ignores heatmap cells with no figure", () => {
    expect(topCell([{ row: "CBD", column: "Evening", value: null }])).toBeUndefined()
  })

  it("lines up the period before by day, leaving gaps where it has no figure", () => {
    const now = [{ day: "2026-11-03", spent: 5 }, { day: "2026-11-04", spent: null }, { day: "2026-11-05", spent: 7 }]
    expect(overlayPrevious(now, [{ day: "2026-10-31", spent: 0 }, { day: "2026-11-01", spent: 2 }], "spent")).toEqual([
      { day: "2026-11-03", value: 5, previous: 0 },
      { day: "2026-11-04", value: null, previous: 2 },
      { day: "2026-11-05", value: 7, previous: null },
    ])
    expect(overlayPrevious(now, undefined, "spent").every((p) => p.previous === null)).toBe(true)
  })

  it("compares with the period before only when there is one", () => {
    expect(versus(101, 100)).toBe("about the same as the period before")
    expect(versus(150, 100)).toBe("up 50% on the period before")
    expect(versus(5, 0)).toBeUndefined()
  })
})
