import { describe, expect, it, vi } from "vitest"

const { findMany } = vi.hoisted(() => ({ findMany: vi.fn() }))
vi.mock("@/lib/prisma", () => ({ prisma: { campaign: { findMany }, accountRestriction: { findMany: async () => [] } } }))
vi.mock("@/lib/api-utils", () => ({ requireOpsPermissionAccess: vi.fn(async () => ({})) }))

import type { CampaignBoardDto } from "@workspace/ops-contracts"

import { GET } from "./route"

function row(id: number, status: string) {
  return {
    id,
    name: `Campaign ${id}`,
    contact_email: null,
    market: null,
    format: "taxi_top",
    budget_kes: null,
    starts_on: null,
    ends_on: null,
    status,
    submitted_at: null,
    reviewed_at: null,
    reviewed_by_email: null,
    review_reason: null,
    funded_at: null,
    created_at: new Date("2026-12-01T09:00:00Z"),
    _count: { creatives: 0 },
    org: null,
  }
}

describe("GET /v1/campaigns/board", () => {
  it("puts a status the board doesn't know in Closed instead of dropping it", async () => {
    findMany.mockImplementation(async ({ where }: { where: { status: unknown } }) =>
      [row(1, "paused"), row(2, "submitted")].filter((r) =>
        JSON.stringify(where.status).includes("not")
          ? r.status !== "draft"
          : (where.status as { in: string[] }).in.includes(r.status),
      ),
    )

    const body = (await (await GET()).json()) as CampaignBoardDto
    const closed = body.columns.find((c) => c.stage === "closed")!
    expect(closed.items.map((i) => i.id)).toEqual([1])
    expect(body.columns.some((c) => c.stage === "draft")).toBe(false)
  })
})
