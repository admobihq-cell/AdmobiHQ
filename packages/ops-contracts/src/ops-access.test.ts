import { expect, it } from "vitest"

import { opsAllows, opsScreenRule, opsTabs } from "./ops-access"

it("picks tabs from what the person may open", () => {
  expect(opsTabs({ role: "admin", permissions: [] })).toEqual(["dashboard", "campaigns", "finances", "respond", "browse"])
  expect(opsTabs({ role: "member", permissions: ["finances"] })).toEqual(["dashboard", "finances", "browse"])
  expect(opsTabs({ role: "member", permissions: ["safety"] })).toEqual(["dashboard", "respond", "browse"])
  expect(opsTabs({ role: "member", permissions: ["leads", "fleet"] })).toEqual(["dashboard", "tab-fleet", "tab-leads", "browse"])
  expect(opsTabs({ role: "member", permissions: ["leads", "fleet", "drivers", "support", "campaigns"] })).toEqual(["dashboard", "campaigns", "respond", "tab-drivers", "browse"])
  expect(opsTabs({ role: "member", permissions: [] })).toEqual(["dashboard", "browse"])
})

it("checks a route by its nearest rule", () => {
  const support = { role: "member", permissions: ["support"] } as const
  expect(opsAllows(support, opsScreenRule("support/[id]"))).toBe(true)
  expect(opsAllows(support, opsScreenRule("sos/[id]"))).toBe(false)
  expect(opsAllows(support, opsScreenRule("team/roles/[id]"))).toBe(false)
  expect(opsAllows(support, opsScreenRule("dashboards/support"))).toBe(true)
  expect(opsAllows(support, opsScreenRule("dashboards/fleet"))).toBe(false)
  expect(opsAllows(support, opsScreenRule("profile"))).toBe(true)
  expect(opsAllows({ role: "admin", permissions: [] }, opsScreenRule("team/index"))).toBe(true)
})
