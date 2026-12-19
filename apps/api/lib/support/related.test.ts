import { describe, expect, it, vi } from "vitest"

const listOwnedCampaigns = vi.fn()
vi.mock("@/lib/campaigns/campaign-store", () => ({ listOwnedCampaigns }))
vi.mock("@/lib/analytics/finance-queries", () => ({ listInvoices: vi.fn(async () => []) }))
vi.mock("@/lib/billing/documents", () => ({ listCustomerBillingDocuments: vi.fn(async () => []) }))
vi.mock("@/lib/prisma", () => ({ prisma: { payment: { findMany: vi.fn(async () => []) } } }))

const { listSupportLinks } = await import("@/lib/support/related")

describe("listSupportLinks", () => {
  it("offers only the caller's own org campaigns", async () => {
    listOwnedCampaigns.mockResolvedValue([{ id: 7, name: "Festive", status: "approved" }])
    const links = await listSupportLinks({ orgId: 3, permissions: new Set(["campaigns:read"]) }, "campaign")
    expect(listOwnedCampaigns).toHaveBeenCalledWith(3)
    expect(links.map((l) => l.id)).toEqual([7])
  })

  it("offers nothing without the permission, or for other categories", async () => {
    const access = { orgId: 3, permissions: new Set<never>() }
    expect(await listSupportLinks(access, "campaign")).toEqual([])
    expect(await listSupportLinks(access, "billing")).toEqual([])
    expect(await listSupportLinks({ orgId: 3, permissions: new Set(["campaigns:read"]) }, "general")).toEqual([])
  })
})
