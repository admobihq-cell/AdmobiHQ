import { describe, expect, it } from "vitest"

import { clearBlankFields } from "./form-fields"
import { formatDate, formatDateTime } from "./format"
import { announcementTemplateUpdateSchema } from "./outreach"
import { leadUpdateSchema, paginationSchema, statsRangeSchema } from "./schemas"

it("a list link with nonsense in it falls back to the defaults instead of throwing", () => {
  expect(paginationSchema.parse({ page: "abc", pageSize: "500", sortDir: "sideways" })).toMatchObject({
    page: 1,
    pageSize: 20,
    sortDir: "desc",
  })
  expect(paginationSchema.parse({ page: "3", pageSize: "50", sortDir: "asc" })).toMatchObject({ page: 3, pageSize: 50, sortDir: "asc" })
  expect(paginationSchema.parse({})).toMatchObject({ page: 1, pageSize: 20, sortDir: "desc" })
  expect(statsRangeSchema.parse({ range: "nope" }).range).toBe("30d")
})

it("dates read as Nairobi's, whatever zone the machine is in", () => {
  // 22:30 UTC is already the next day in Nairobi.
  expect(formatDate("2026-12-26T22:30:00Z")).toContain("27")
  expect(formatDateTime("2026-12-26T22:30:00Z")).toMatch(/27.*1:30/)
})

describe("editing a record", () => {
  it("changes only what was sent: defaults must not fill in the rest", () => {
    expect(leadUpdateSchema.parse({ status: "contacted" })).toEqual({ status: "contacted" })
    expect(announcementTemplateUpdateSchema.parse({ name: "New name" })).toEqual({ name: "New name" })
  })

  it("empties a field someone cleared, and never the status", () => {
    const payload = clearBlankFields({ contact_name: "Jane", phone: undefined, status: undefined })
    expect(payload).toEqual({ contact_name: "Jane", phone: null, status: undefined })
    expect(leadUpdateSchema.parse(payload).phone).toBeNull()
    expect(leadUpdateSchema.safeParse({ contact_name: null }).success).toBe(false)
  })
})
