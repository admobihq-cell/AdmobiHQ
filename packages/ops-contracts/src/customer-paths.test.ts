import { describe, expect, it } from "vitest"

import { mediaListPath, reportPath, transactionsPath } from "./customer-paths"

describe("customer paths", () => {
  it("prefers a custom pair over a preset", () => {
    expect(reportPath("overview", { range: "30d", from: "2026-11-01", to: "2026-11-07" })).toBe(
      "/v1/customer/reports/overview?from=2026-11-01&to=2026-11-07",
    )
  })

  it("keeps the format filter apart from the CSV switch", () => {
    expect(reportPath("delivery", { range: "7d" }, { format: "taxi_top" }, true)).toBe(
      "/v1/customer/reports/delivery?range=7d&format=taxi_top&export=csv",
    )
  })

  it("exports every transaction, not the page on screen", () => {
    expect(transactionsPath({ range: { range: "90d" }, page: 3 }, true)).toBe(
      "/v1/customer/finance/transactions?range=90d&format=csv",
    )
    expect(transactionsPath({ range: { range: "90d" }, page: 3 })).toContain("page=3")
  })

  it("maps each media filter to its own parameter", () => {
    const path = (filter: "all" | "video" | "unused" | "starred") =>
      mediaListPath({ page: 1, search: "", filter, sort: "newest", folderId: null })
    expect(path("all")).toBe("/v1/customer/media?page=1&pageSize=24")
    expect(path("video")).toContain("type=video")
    expect(path("unused")).toContain("usage=unused")
    expect(path("starred")).toContain("starred=true")
  })
})
