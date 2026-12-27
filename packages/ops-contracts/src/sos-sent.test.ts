import { expect, it } from "vitest"

import { justSentReport } from "./sos-sent"

it("finds the report a lost answer hid, and never an older, closed or different one", () => {
  const sentAt = Date.parse("2026-12-27T10:00:00Z")
  const report = (type: string, status: string, created_at: string) => ({ type, status, created_at })
  const mine = report("accident", "new", "2026-12-27T10:00:04Z")
  expect(justSentReport([mine], "accident", sentAt)).toBe(mine)
  expect(justSentReport([report("theft", "new", mine.created_at)], "accident", sentAt)).toBeUndefined()
  expect(justSentReport([report("accident", "cancelled", mine.created_at)], "accident", sentAt)).toBeUndefined()
  expect(justSentReport([report("accident", "new", "2026-12-27T09:50:00Z")], "accident", sentAt)).toBeUndefined()
})
