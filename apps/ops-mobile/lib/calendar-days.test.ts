import type { AreaFillCell, OpsCalendarCampaign } from "@workspace/ops-contracts"
import { expect, it } from "vitest"

import { calendarRange, daySummaries, fillLabel, stepDay } from "./calendar-days"

it("covers whole months and Monday to Sunday weeks, across a year end and a leap day", () => {
  expect(calendarRange("month", "2028-02-15")).toEqual({ from: "2028-02-01", to: "2028-02-29" })
  expect(calendarRange("week", "2027-01-02")).toEqual({ from: "2026-12-28", to: "2027-01-03" })
  expect(calendarRange("week", "2027-01-04")).toEqual({ from: "2027-01-04", to: "2027-01-10" })
})

it("steps to the next month without skipping a short one", () => {
  expect(stepDay("month", "2027-01-31", 1)).toBe("2027-02-01")
  expect(stepDay("month", "2027-01-31", -1)).toBe("2026-12-01")
  expect(stepDay("week", "2026-12-30", 1)).toBe("2027-01-06")
})

it("adds up a day's space and the campaigns running on it", () => {
  const cell = (day: string, capacityUnits: number | null, usedUnits: number) => ({ day, capacityUnits, usedUnits, market: "CBD", daypart: "morning", holders: [] }) as unknown as AreaFillCell
  const campaign = { starts_on: "2027-01-02", ends_on: "2027-01-09" } as OpsCalendarCampaign
  const days = daySummaries("2027-01-01", "2027-01-03", [cell("2027-01-01", 10, 2), cell("2027-01-01", 10, 4), cell("2027-01-02", 10, 11), cell("2027-01-02", 10, 0), cell("2027-01-03", null, 5)], [campaign])
  expect(days.map((d) => [fillLabel(d), d.campaigns])).toEqual([["30%", 0], ["Over", 1], [null, 1]])
  expect(fillLabel({ share: 0.999, oversold: false })).toBe("99%")
  expect(fillLabel({ share: 1, oversold: false })).toBe("Full")
})
