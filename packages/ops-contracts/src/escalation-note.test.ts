import { expect, it } from "vitest"

import { sosEmptyText } from "./escalation-note"

it("only says there are no incidents when the count of new reports says so too", () => {
  const quiet = { filtered: false, unacked: 0, count: "known" } as const
  expect(sosEmptyText(quiet)).toBe("No incidents. Good.")
  expect(sosEmptyText({ ...quiet, unacked: 1 })).toContain("new reports")
  expect(sosEmptyText({ ...quiet, count: "pending" })).toBe("Checking for new reports…")
  expect(sosEmptyText({ ...quiet, count: "failed" })).toBe("No reports loaded.")
  // A count from before it started failing still counts.
  expect(sosEmptyText({ ...quiet, unacked: 2, count: "failed" })).toContain("new reports")
  expect(sosEmptyText({ ...quiet, filtered: true })).toBe("No reports match these filters.")
})
