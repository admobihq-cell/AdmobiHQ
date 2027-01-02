import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"

const ops = vi.hoisted(() => ({ userId: "ops", email: "ops@admobihq.com", role: "admin", permissions: [] as string[] }))
vi.mock("@/lib/api-utils", async () => ({ ...(await vi.importActual<object>("@/lib/api-utils")), requireOpsPermissionAccess: async () => ({ access: ops }) }))
vi.mock("@/lib/customer/customer-clerk", () => ({
  customerClerkClient: { users: { getUserList: async () => ({ data: [] }) } },
  getCustomerEmail: async () => null,
  getCustomerName: async () => null,
}))
vi.mock("@/lib/email/send-email", () => ({ sendEmail: async () => ({ success: true }), sendAdminEmail: async () => undefined }))
vi.mock("@/lib/push/user-push", () => ({ notifyUserPush: async () => undefined }))
vi.mock("@/lib/realtime", async () => ({ ...(await vi.importActual<object>("@/lib/realtime")), publishLive: async () => undefined }))

import { POST as bulkRoute } from "@/app/v1/campaigns/bulk-review/route"
import { campaignPage } from "@/lib/queries/campaigns"
import { loadOpsCampaign } from "./ops-campaign"
import { reviewCampaign, type OpsAccess } from "./review-campaign"

const DAY = 86_400_000
const databaseUrl = testDatabaseUrl()

describe.skipIf(!databaseUrl)("reviewing campaigns of a suspended organization", { timeout: 60_000 }, () => {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
  const tag = `review-suspended-${Date.now()}`
  const access = ops as unknown as OpsAccess
  let orgId = 0

  const campaign = (over: object = {}) =>
    prisma.campaign.create({
      data: { clerk_user_id: tag, org_id: orgId, name: `${tag} c`, budget_kes: 5000, status: "submitted", submitted_at: new Date(), funded_at: new Date(), starts_on: new Date(Date.now() + 5 * DAY), ends_on: new Date(Date.now() + 15 * DAY), ...over },
    })
  const block = (subject_type: string, subject_id: string, kind: string) => ({ subject_type, subject_id, kind, reason: tag, created_by_clerk_id: "x", created_by_email: "x" })
  const suspend = () => prisma.accountRestriction.create({ data: block("org", String(orgId), "suspend") })
  const statusOf = async (id: number) => (await prisma.campaign.findUniqueOrThrow({ where: { id } })).status
  const wipe = async () => {
    await prisma.accountRestriction.deleteMany({ where: { reason: tag } })
    await prisma.auditEvent.deleteMany({ where: { org_id: orgId } })
    await prisma.campaign.deleteMany({ where: { clerk_user_id: tag } })
  }

  beforeAll(async () => void (orgId = (await prisma.advertiserOrg.create({ data: { name: tag } })).id))
  beforeEach(wipe)
  afterAll(async () => {
    await wipe()
    await prisma.customerNotification.deleteMany({ where: { clerk_user_id: tag } })
    await prisma.advertiserOrg.deleteMany({ where: { id: orgId } })
    await prisma.$disconnect()
  })

  it("can't be approved, alone or in bulk; rejecting, asking for changes and unapproving still work", async () => {
    const [a, b, c, running] = [await campaign(), await campaign(), await campaign(), await campaign({ status: "approved" })]
    await suspend()
    const error = "This organization is suspended. Lift the suspension first."
    expect(await reviewCampaign(access, a.id, { decision: "approved" })).toEqual({ ok: false, status: 409, error, code: "org_suspended" })
    const bulk = await bulkRoute(new Request("http://localhost", { method: "POST", body: JSON.stringify({ ids: [a.id, b.id], decision: "approved" }) }))
    expect(await bulk.json()).toEqual({ updated: [], skipped: [{ id: a.id, error, code: "org_suspended" }, { id: b.id, error, code: "org_suspended" }] })
    expect(await statusOf(a.id)).toBe("submitted")
    expect(await reviewCampaign(access, b.id, { decision: "rejected", reason: "No" })).toMatchObject({ ok: true })
    expect(await reviewCampaign(access, c.id, { decision: "changes_requested", reason: "Blurry" })).toMatchObject({ ok: true })
    expect(await reviewCampaign(access, running.id, { decision: "changes_requested", reason: "Blurry" })).toMatchObject({ ok: true })
  })

  it("is refused when the suspension lands while the reviewer presses Approve", async () => {
    const c = await campaign()
    let approving: ReturnType<typeof reviewCampaign>
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM advertiser_orgs WHERE id = ${orgId} FOR UPDATE`
      approving = reviewCampaign(access, c.id, { decision: "approved" })
      await new Promise((resolve) => setTimeout(resolve, 500))
      await tx.accountRestriction.create({ data: block("org", String(orgId), "suspend") })
    }, { timeout: 15_000 })
    expect(await approving!).toMatchObject({ ok: false, status: 409 })
    expect(await statusOf(c.id)).toBe("submitted")
  })

  it("a banned person's paid campaign can be approved", async () => {
    const c = await campaign()
    await prisma.accountRestriction.create({ data: block("customer", tag, "ban") })
    expect(await reviewCampaign(access, c.id, { decision: "approved" })).toMatchObject({ ok: true })
  })

  it("one that has ended can't be approved, only rejected; one that should have started can", async () => {
    const ended = await campaign({ starts_on: new Date(Date.now() - 9 * DAY), ends_on: new Date(Date.now() - 2 * DAY) })
    const late = await campaign({ starts_on: new Date(Date.now() - 2 * DAY) })
    expect(await reviewCampaign(access, ended.id, { decision: "approved" })).toMatchObject({ ok: false, status: 409, error: expect.stringMatching(/ended.*[Rr]eject/) })
    expect(await reviewCampaign(access, ended.id, { decision: "rejected", reason: "Too late" })).toMatchObject({ ok: true })
    expect(await reviewCampaign(access, late.id, { decision: "approved" })).toMatchObject({ ok: true })
  })

  it("ops sees which campaigns it concerns", async () => {
    const c = await campaign()
    const seen = async () => [(await loadOpsCampaign(c.id))?.org_suspended, (await campaignPage({ search: tag }, { take: 5 })).find((i) => i.id === c.id)?.org_suspended]
    expect(await seen()).toEqual([false, false])
    await suspend()
    expect(await seen()).toEqual([true, true])
  })
})
