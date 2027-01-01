import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

import type { CampaignBoardDto, CampaignListItemDto } from "@workspace/ops-contracts"

import { testDatabaseUrl } from "@/lib/test-database-url"

vi.mock("@/lib/api-utils", async () => ({
  ...(await vi.importActual<object>("@/lib/api-utils")),
  requireOpsPermissionAccess: vi.fn(async () => ({ access: { userId: "ops_list", email: "l@admobihq.com" } })),
}))

const TAG = "campaign-list-test"

describe.skipIf(!testDatabaseUrl())("ops campaign lists", () => {
  let prisma: typeof import("@/lib/prisma").prisma
  const wipe = async () => {
    await prisma.campaign.deleteMany({ where: { contact_email: { contains: TAG } } })
    await prisma.driverProfile.deleteMany({ where: { clerk_user_id: { startsWith: TAG } } })
    await prisma.advertiserOrg.deleteMany({ where: { name: { startsWith: TAG } } })
  }
  const list = async (query: string) => {
    const { GET } = await import("./route")
    return (await (await GET(new Request(`http://localhost/v1/campaigns?search=${TAG}&${query}`))).json()) as { total: number; items: CampaignListItemDto[] }
  }
  const names = async (query: string) => (await list(query)).items.map((c) => c.name)

  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma
    await wipe()
    const make = (name: string, day: number, more: object = {}) =>
      prisma.campaign.create({
        data: { name, contact_email: `c@${TAG}.test`, objective: "awareness", status: "submitted", submitted_at: new Date(Date.UTC(2026, 5, day)), ...more },
      })
    const live = await make("Live", 1, { status: "approved" })
    const loading = await make("Loading", 2, { status: "approved" })
    await make("First", 3)
    await make("Extends", 4, { continues_campaign_id: live.id, continues_mode: "extend" })
    await make("Adds A", 5, { continues_campaign_id: live.id, continues_mode: "add_budget" })
    await make("Adds B", 6, { continues_campaign_id: live.id, continues_mode: "add_budget" })
    // The campaign it added to is gone, so the mode means nothing.
    await make("Orphan", 7, { continues_mode: "add_budget" })
    await make("Adds, decided", 8, { status: "approved", continues_campaign_id: live.id, continues_mode: "add_budget" })
    const change = { slot: "main", old_name: "a", new_name: "b", requested_by: TAG }
    await prisma.campaignCreativeChange.createMany({
      data: [
        { ...change, campaign_id: live.id, status: "pending" },
        { ...change, campaign_id: live.id, status: "loaded" },
        { ...change, campaign_id: loading.id, status: "approved" },
      ] as never,
    })
  })
  afterAll(async () => {
    await wipe()
    await prisma.$disconnect()
  })

  it("says which campaigns have new artwork, and filters by the same thing", async () => {
    const all = (await list("pageSize=50")).items
    expect(all.find((c) => c.name === "First")!.artwork_change).toBeNull()
    for (const status of ["pending", "approved"] as const) {
      const shown = all.filter((c) => c.artwork_change === status).map((c) => c.name)
      expect(shown).toHaveLength(1)
      expect(await names(`artworkChange=${status}`)).toEqual(shown)
    }
  })

  it("puts budget waiting to be added first in the review queue, across pages", async () => {
    const queue = ["Adds A", "Adds B", "First", "Extends", "Orphan"]
    expect(await names("status=submitted&sort=oldest")).toEqual(queue)
    const pages = await Promise.all([1, 2, 3, 4, 5].map((page) => list(`status=submitted&sort=oldest&pageSize=1&page=${page}`)))
    expect(pages.flatMap((p) => p.items.map((c) => c.name))).toEqual(queue)
    expect(pages[0]!.total).toBe(5)
    // Newest first stays newest first.
    expect((await names("status=submitted"))[0]).toBe("Orphan")
  })

  it("does the same on the board", async () => {
    const { GET } = await import("./board/route")
    const { columns } = (await (await GET()).json()) as CampaignBoardDto
    const mine = (stage: string) => columns.find((c) => c.stage === stage)!.items.filter((c) => c.contact_email?.includes(TAG))
    expect(mine("in_review").map((c) => c.name)).toEqual(["Adds B", "Adds A", "Orphan", "Extends", "First"])
    expect(columns.flatMap((c) => c.items).find((c) => c.name === "Live" && c.contact_email?.includes(TAG))?.artwork_change).toBe("pending")
  })

  it("gives driver applications and organizations a fixed order, and ignores an unknown status", async () => {
    const created_at = new Date("2026-06-01T09:00:00Z")
    await prisma.driverProfile.createMany({
      data: Array.from({ length: 6 }, (_, i) => ({ clerk_user_id: `${TAG}${i}`, full_name: TAG, status: i ? "submitted" : "draft", created_at })),
    })
    await prisma.advertiserOrg.createMany({ data: Array.from({ length: 5 }, (_, i) => ({ name: `${TAG} ${i}`, created_at })) as never })
    for (const route of ["driver-applications", "advertiser-orgs"]) {
      const { GET } = (await (route === "driver-applications" ? import("../driver-applications/route") : import("../advertiser-orgs/route"))) as { GET: (r: Request) => Promise<Response> }
      const ids: number[] = []
      for (const page of [1, 2, 3, 4, 5]) {
        const body = (await (await GET(new Request(`http://localhost/x?search=${TAG}&status=nope&pageSize=1&page=${page}`))).json()) as { total: number; items: { id: number }[] }
        expect([route, body.total]).toEqual([route, 5])
        ids.push(body.items[0]!.id)
      }
      expect(ids).toEqual([...ids].sort((a, b) => b - a))
    }
  })
})
