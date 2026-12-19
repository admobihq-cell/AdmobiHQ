import { describe, expect, it } from "vitest"

import {
  CAMPAIGN_STAGES,
  briefCompleteness,
  campaignStage,
  groupByStage,
  type CampaignStage,
} from "./campaign-phase"

describe("campaignStage", () => {
  it.each([
    ["draft", "unscheduled", "draft"],
    ["submitted", "unscheduled", "in_review"],
    ["changes_requested", "unscheduled", "needs_changes"],
    ["rejected", "unscheduled", "needs_changes"],
    ["cancelled", "unscheduled", "closed"],
    ["approved", "scheduled", "scheduled"],
    ["approved", "unscheduled", "scheduled"],
    ["approved", "live", "live"],
    ["approved", "completed", "completed"],
    ["paused", "unscheduled", "closed"],
  ] as const)("%s + %s → %s", (status, phase, expected) => {
    expect(campaignStage(status, phase)).toBe(expected)
  })
})

describe("groupByStage", () => {
  const stageOf = (item: { stage: CampaignStage }) => item.stage

  it("caps a column but reports the uncapped total", () => {
    const items = [1, 2, 3].map((id) => ({ id, stage: "in_review" as const }))
    const column = groupByStage(items, stageOf, 2).find((c) => c.stage === "in_review")!
    expect(column.items.map((i) => i.id)).toEqual([1, 2])
    expect(column.total).toBe(3)
  })

  it("always returns every stage in order", () => {
    const result = groupByStage([{ stage: "live" as const }], stageOf)
    expect(result.map((c) => c.stage)).toEqual([...CAMPAIGN_STAGES])
  })

  it("returns empty columns for no items", () => {
    const result = groupByStage([], stageOf)
    expect(result).toHaveLength(7)
    expect(result.every((c) => c.total === 0 && c.items.length === 0)).toBe(true)
  })
})

describe("briefCompleteness", () => {
  const full = {
    name: "Launch",
    market: "CBD",
    format: "taxi_top",
    budget_kes: "50000",
    starts_on: "2026-12-20",
    ends_on: "2026-12-30",
    creative_count: 1,
  }

  it("counts a complete brief as 6 of 6", () => {
    expect(briefCompleteness(full)).toEqual({ filled: 6, total: 6, missing: [] })
  })

  it("treats blanks, missing dates and no creatives as unfilled", () => {
    expect(
      briefCompleteness({ ...full, market: "  ", ends_on: null, creative_count: 0 }),
    ).toEqual({ filled: 3, total: 6, missing: ["market", "dates", "creative"] })
  })
})
