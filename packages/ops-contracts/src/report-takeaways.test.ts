import { describe, expect, it } from "vitest"

import { leader, topCell, versus } from "./report-takeaways"

describe("report takeaways", () => {
  it("names the leader and its share, or nothing", () => {
    expect(leader([])).toBeUndefined()
    expect(leader([{ name: "A", value: 1 }, { name: "B", value: 3 }])).toEqual({ name: "B", value: 3, share: 0.75 })
  })

  it("ignores heatmap cells with no figure", () => {
    expect(topCell([{ row: "CBD", column: "Evening", value: null }])).toBeUndefined()
  })

  it("compares with the period before only when there is one", () => {
    expect(versus(101, 100)).toBe("about the same as the period before")
    expect(versus(150, 100)).toBe("up 50% on the period before")
    expect(versus(5, 0)).toBeUndefined()
  })
})
