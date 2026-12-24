import { expect, test } from "vitest"

import { scopeSubmissions } from "./overview-scope"

const overview = {
  totals: { leads: 1, fleet: 2, drivers: 4, waitlist: 8, mediaKit: 16 },
  byType: [
    { name: "Campaign Leads", value: 1 },
    { name: "Fleet Partners", value: 2 },
    { name: "Drivers", value: 4 },
    { name: "Waitlist", value: 8 },
    { name: "Media Kit", value: 16 },
  ],
  budgetMix: [{ name: "50k+", value: 1 }],
  driversByCity: [{ name: "Nairobi", value: 4 }],
}

test("a support-only viewer sees no submissions at all", () => {
  expect(scopeSubmissions(overview, (p) => p === "support")).toBe(null)
})

test("a drivers-only viewer sees only driver numbers", () => {
  const scoped = scopeSubmissions(overview, (p) => p === "drivers")
  expect(
    scoped?.forms.map((f) => ({ key: f.key, value: f.value })),
  ).toEqual(    [{ key: "drivers", value: 4 }])
  expect(scoped?.total).toBe(4)
  expect(scoped?.byType).toEqual([{ name: "Drivers", value: 4 }])
  expect(scoped?.budgetMix).toBe(null)
  expect(scoped?.driversByCity).toEqual(overview.driversByCity)
})

test("a viewer with every form sees everything", () => {
  const scoped = scopeSubmissions(overview, () => true)
  expect(scoped?.total).toBe(31)
  expect(scoped?.byType.length).toBe(5)
})

test("each form compares against the previous window when there is one", () => {
  const withPrev = { ...overview, previous: { leads: 2, fleet: 2, drivers: 2, waitlist: 8, mediaKit: 16 } }
  const scoped = scopeSubmissions(withPrev, () => true)
  expect(scoped?.forms.find((f) => f.key === "leads")?.delta.change).toBe(-50)
  expect(scoped?.forms.find((f) => f.key === "drivers")?.delta.change).toBe(100)
  expect(scopeSubmissions(overview, () => true)?.forms[0]?.delta.change).toBe(null)
})
