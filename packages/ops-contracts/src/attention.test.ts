import { describe, expect, it } from "vitest"

import type { FinanceSummaryDto, ReportCampaignRowDto } from "./analytics"
import { buildAttentionItems } from "./attention"
import type { CampaignDto } from "./types"

const finance = (level: string, availableKes: number, runwayDays: number | null = null) =>
  ({ availableKes, funding: { level, runwayDays } }) as unknown as FinanceSummaryDto
const campaign = (id: number, status: string) => ({ id, name: `C${id}`, status }) as CampaignDto

describe("buildAttentionItems", () => {
  it("leads with a shortfall, then campaigns that aren't on track", () => {
    const rows = [
      { id: 1, name: "Fine", health: { level: "on_track", reason: "" } },
      { id: 2, name: "Late", health: { level: "at_risk", reason: "Behind schedule", nextAction: null } },
    ] as unknown as ReportCampaignRowDto[]
    const items = buildAttentionItems({ finance: finance("short", -500), rows, campaigns: [] })
    expect(items.map((i) => [i.title, i.href])).toEqual([
      ["Short KES 500", "/billing"],
      ["Late", "/campaigns/2"],
    ])
  })

  it("falls back to campaigns sent back when reports aren't visible", () => {
    const items = buildAttentionItems({
      finance: undefined,
      rows: undefined,
      campaigns: [campaign(1, "draft"), campaign(2, "changes_requested"), campaign(3, "rejected")],
    })
    expect(items.map((i) => i.href)).toEqual(["/campaigns/2", "/campaigns/3"])
  })
})
