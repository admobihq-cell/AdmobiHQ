import { describe, expect, it } from "vitest"

import { droppedFiltersNote, filterOptions, filterValueLabel, sameFilters, viewsFor } from "./list-filter-ui"
import { readReportView, reportDroppedNote } from "./report-views"

const view = (id: number, query: Record<string, string>) => ({ id, page: "users", name: `v${id}`, query, isDefault: false, updatedAt: "" })

describe("list filters on screen", () => {
  it("offers drafts only when one is already chosen", () => {
    expect(filterOptions("driver_applications", "status", undefined).map((o) => o.value)).not.toContain("draft")
    expect(filterOptions("driver_applications", "status", "draft").map((o) => o.value)).toContain("draft")
    expect(filterOptions("support", "assignedToClerkId", "user_1")).toEqual([])
  })

  it("says periods and order in words", () => {
    expect(filterValueLabel("period", "30d")).toBe("Last 30 days")
    expect(filterValueLabel("sort", "oldest")).toBe("Longest wait first")
    expect(filterValueLabel("status", "in_progress")).toBe("in progress")
  })

  it("compares filters whatever their order", () => {
    expect(sameFilters({ a: "1", b: "2" }, { b: "2", a: "1" })).toBe(true)
    expect(sameFilters({ a: "1" }, { a: "1", b: "2" })).toBe(false)
    expect(sameFilters({ a: "1" }, { b: "1" })).toBe(false)
  })

  it("keeps drivers' views off the customers list", () => {
    const views = [view(1, { type: "drivers" }), view(2, { type: "customers", search: "x" })]
    expect(viewsFor(views, { type: "customers" }).map((v) => v.id)).toEqual([2])
    expect(viewsFor(views, {}).length).toBe(2)
  })

  it("names what was left out", () => {
    expect(droppedFiltersNote([])).toBeNull()
    expect(droppedFiltersNote(["market"])).toBe(
      "This list no longer has one of the filters you opened it with: Area. It was left out, so you may see more rows than you expect.",
    )
    expect(droppedFiltersNote(["market", "old_thing"])).toContain("some of the filters you opened it with: Area, old thing. They were")
  })
})

describe("readReportView", () => {
  const good = { tab: "delivery", range: "7d", campaign: "4", market: "CBD" }

  it("keeps what still works, and a range as words", () => {
    expect(readReportView(good, [4, 5])).toEqual({ query: good, dropped: [] })
  })

  it("drops and names a campaign of another organization", () => {
    expect(readReportView(good, [5])).toEqual({ query: { tab: "delivery", range: "7d", market: "CBD" }, dropped: ["campaign"] })
    expect(readReportView({ campaign: "4x" }, null).dropped).toEqual(["campaign"])
  })

  it("leaves the campaign alone while the organization's campaigns aren't known", () => {
    expect(readReportView(good, null).dropped).toEqual([])
  })

  it("drops values and filters that don't exist, which the API would refuse", () => {
    const read = readReportView({ tab: "nope", range: "12y", market: "Atlantis", format: "x", daypart: "y", colour: "red" }, [])
    expect(read.query).toEqual({})
    expect(read.dropped.sort()).toEqual(["colour", "daypart", "format", "market", "range", "tab"])
  })

  it("takes two dates together or not at all", () => {
    const dates = { from: "2026-12-01", to: "2026-12-31" }
    expect(readReportView({ ...dates, range: "7d" }, [])).toEqual({ query: dates, dropped: [] })
    const broken: Record<string, string>[] = [{ from: "2026-12-01" }, { from: "2026-12-31", to: "2026-12-01" }, { from: "2020-01-01", to: "2026-12-01" }, { from: "x", to: "y" }]
    for (const bad of broken) expect(readReportView(bad, [])).toEqual({ query: {}, dropped: ["dates"] })
  })

  it("says so in plain words", () => {
    expect(reportDroppedNote([])).toBeNull()
    expect(reportDroppedNote(["campaign"])).toBe(
      "The campaign chosen here isn't in this organization, so it was left out and you're seeing every campaign.",
    )
    expect(reportDroppedNote(["market", "dates"])).toBe("These choices no longer work here and were left out: Market, Dates.")
    expect(reportDroppedNote(["campaign", "market"])).toBe(
      "The campaign chosen here isn't in this organization, so it was left out and you're seeing every campaign. These choices no longer work here and were left out: Market.",
    )
  })
})
