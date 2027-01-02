import { describe, expect, it } from "vitest"

import { BULK_REVIEW_MAX, bulkReviewSummary, suspendedNote, toggleSelection } from "./bulk-review-ui"

describe("bulkReviewSummary", () => {
  it("says what happened, with the web's wording for skipped rows", () => {
    expect(bulkReviewSummary("approved", { updated: [1, 2], skipped: [{ id: 3, error: "x" }] })).toBe(
      "2 approved, 1 skipped (not in review)",
    )
    expect(bulkReviewSummary("rejected", { updated: [4], skipped: [] })).toBe("1 rejected")
  })

  it("names a suspended organization, which is in review but can't be approved", () => {
    const suspended = { id: 1, error: "This organization is suspended. Lift the suspension first." }
    expect(bulkReviewSummary("approved", { updated: [3], skipped: [suspended, { id: 2, error: "x" }] })).toBe(
      "1 approved, 1 skipped (not in review), 1 skipped (organization suspended)",
    )
    expect([suspendedNote(3, 0), suspendedNote(3, 1)]).toEqual([null, "1 of them belongs to a suspended organization and will be skipped."])
    expect(suspendedNote(2, 2)).toContain("can't be approved")
  })

  it("goes by the code, whatever the words are", () => {
    expect(bulkReviewSummary("approved", { updated: [], skipped: [{ id: 1, error: "Reworded", code: "org_suspended" }, { id: 2, error: "y" }] })).toBe(
      "Nothing approved, 1 skipped (not in review), 1 skipped (organization suspended)",
    )
  })

  it("does not claim success when nothing changed", () => {
    expect(bulkReviewSummary("approved", { updated: [], skipped: [{ id: 1, error: "x" }, { id: 2, error: "y" }] })).toBe(
      "Nothing approved, 2 skipped (not in review)",
    )
  })
})

describe("toggleSelection", () => {
  it("adds and removes without mutating the original", () => {
    const a = new Set([1])
    const b = toggleSelection(a, 2)
    expect([...b]).toEqual([1, 2])
    expect([...a]).toEqual([1])
    expect([...toggleSelection(b, 1)]).toEqual([2])
  })

  it("stops at the API's batch limit instead of sending a request that would 400", () => {
    const full = new Set(Array.from({ length: BULK_REVIEW_MAX }, (_, i) => i + 1))
    expect(toggleSelection(full, 999).size).toBe(BULK_REVIEW_MAX)
    expect(toggleSelection(full, 1).size).toBe(BULK_REVIEW_MAX - 1) // deselecting still works
  })
})
