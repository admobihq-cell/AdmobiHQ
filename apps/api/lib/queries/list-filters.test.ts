import { describe, expect, it } from "vitest"

import { campaignWhere, cleanFilters, driverApplicationWhere, periodStart } from "./list-filters"

describe("cleanFilters", () => {
  it("keeps what the list knows and drops everything else", () => {
    expect(cleanFilters("campaigns", { status: "submitted", market: "Atlantis", page: 2, sortBy: "x", search: "  Jane " })).toEqual({
      status: "submitted",
      search: "Jane",
    })
  })

  it("takes out null bytes, which Postgres refuses, and caps long text", () => {
    expect(cleanFilters("leads", { search: "a\0b" })).toEqual({ search: "ab" })
    expect(cleanFilters("leads", { search: "\0" })).toEqual({})
    expect(cleanFilters("leads", { search: "x".repeat(5000) }).search).toHaveLength(200)
  })
})

describe("drafts", () => {
  it("are left out of campaigns and driver applications unless asked for", () => {
    for (const where of [campaignWhere, driverApplicationWhere]) {
      expect((where({}).status as { in: string[] }).in).toContain("submitted")
      expect((where({}).status as { in: string[] }).in).not.toContain("draft")
      expect(where({ status: "draft" }).status).toBe("draft")
    }
  })
})

describe("periodStart", () => {
  // 00:30 on 1 March in Nairobi is still 28 February in UTC.
  const now = new Date("2027-02-28T21:30:00Z")
  it("counts Nairobi days", () => {
    expect(periodStart("this_month", now).toISOString()).toBe("2027-02-28T21:00:00.000Z")
    expect(periodStart("7d", now).toISOString()).toBe("2027-02-22T21:00:00.000Z")
    expect(periodStart("30d", now).toISOString()).toBe("2027-01-30T21:00:00.000Z")
  })
})
