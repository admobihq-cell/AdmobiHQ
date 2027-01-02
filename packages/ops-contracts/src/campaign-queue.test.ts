import { expect, it } from "vitest"

import { campaignQueueFigures } from "./campaign-queue"
import type { CampaignBoardDto } from "./types"

const now = new Date("2026-12-10T09:00:00Z")
const board = (columns: { stage: string; total: number; items: object[] }[]) => ({ columns }) as unknown as CampaignBoardDto

it("counts the longest wait, unpaid approvals, and the next seven days", () => {
  const figures = campaignQueueFigures(
    board([
      { stage: "in_review", total: 2, items: [{ submitted_at: "2026-12-09T09:00:00Z" }, { submitted_at: "2026-12-06T08:00:00Z" }] },
      {
        stage: "scheduled",
        total: 3,
        items: [
          { funded_at: null, starts_on: "2026-12-10" },
          { funded_at: "2026-12-01T00:00:00Z", starts_on: "2026-12-16" },
          { funded_at: "2026-12-01T00:00:00Z", starts_on: "2026-12-17" },
        ],
      },
      { stage: "live", total: 60, items: [{ ends_on: "2026-12-09" }, { ends_on: "2026-12-12" }] },
    ]),
    now,
  )
  // A column with more than it sent says so.
  expect(figures).toEqual({ oldest: "4d", unfunded: "1", starting: "2", ending: "1+" })
})

it("says the queue is clear rather than zero days", () => {
  expect(campaignQueueFigures(board([]), now)).toEqual({ oldest: "—", unfunded: "0", starting: "0", ending: "0" })
})
