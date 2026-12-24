import { describe, expect, it } from "vitest"

import { driverReportCsv, driverReportHtml, paidBetween, reportPeriods } from "./driver-reports"
import { sampleDay, sampleTelemetry } from "./driver-sample"

describe("reportPeriods", () => {
  it("starts weeks on Monday and crosses the year", () => {
    const [thisWeek, lastWeek, thisMonth, lastMonth] = reportPeriods("2027-01-03") // a Sunday
    expect(thisWeek).toMatchObject({ from: "2026-12-28", to: "2027-01-03" })
    expect(lastWeek).toMatchObject({ from: "2026-12-21", to: "2026-12-27" })
    expect(thisMonth).toMatchObject({ from: "2027-01-01", month: "2027-01" })
    expect(lastMonth).toMatchObject({ from: "2026-12-01", to: "2026-12-31", month: "2026-12" })
  })
})

describe("paidBetween", () => {
  it("counts only settled money that landed inside the period", () => {
    const items = [
      { status: "settled", paidAt: "2026-12-08T09:00:00Z", amountKes: 100 },
      { status: "settled", paidAt: "2026-11-30T09:00:00Z", amountKes: 10 },
      { status: "processing", paidAt: null, amountKes: 1 },
      { status: "reversed", paidAt: "2026-12-08T09:00:00Z", amountKes: 1000 },
    ]
    expect(paidBetween(items, "2026-12-01", "2026-12-31")).toBe(100)
  })
})

it("writes one line per day", () => {
  expect(driverReportCsv([sampleDay("2026-12-01"), sampleDay("2026-12-02")]).trim().split(/\r?\n/)).toHaveLength(3)
})

it("prints every day and the real pay, and escapes the driver's name", () => {
  const range = { from: "2026-12-01", to: "2026-12-31" }
  const html = driverReportHtml({ driver: "<b>Wanjiru</b>", period: { label: "This month", ...range }, ...sampleTelemetry(range), paidKes: 12500 })
  expect(html).toContain("&lt;b&gt;Wanjiru")
  expect(html).toContain("12,500")
  expect(html.split("<tbody>")[1]!.match(/<tr>/g)).toHaveLength(31)
})
