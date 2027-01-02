import { expect, it } from "vitest"

import { AUDIT_ACTIONS } from "./enums"
import { formatLabel } from "./format"

it("shows every action in Activity as plain words", () => {
  expect(formatLabel("billing_document.status_changed")).toBe("billing document status changed")
  expect(AUDIT_ACTIONS.map(formatLabel).filter((label) => /[._]/.test(label))).toEqual([])
})

it("keeps the dots of an address", () => {
  expect(formatLabel("jane@admobihq.com")).toBe("jane@admobihq.com")
})
