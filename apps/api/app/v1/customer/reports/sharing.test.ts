import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { nairobiDay } from "@workspace/ops-contracts"

import { testDatabaseUrl } from "@/lib/test-database-url"

const acting = vi.hoisted(() => ({ orgId: 0, userId: "", isOwner: true, permissions: new Set<string>() }))
const rateLimit = vi.hoisted(() => vi.fn())
const alertOps = vi.hoisted(() => vi.fn())
vi.mock("@/lib/api-utils", async () => ({
  ...(await vi.importActual<object>("@/lib/api-utils")),
  requireCustomerPermissionAccess: vi.fn(async (permission: string) =>
    acting.isOwner || acting.permissions.has(permission) ? { access: { ...acting } } : { error: new Response("{}", { status: 403 }) },
  ),
}))
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: rateLimit }))
vi.mock("@/lib/bookings/booking-notify", () => ({ alertOpsBooking: alertOps }))
vi.mock("@/lib/realtime", async () => ({ ...(await vi.importActual<object>("@/lib/realtime")), publishLive: vi.fn() }))
vi.mock("@/lib/customer/customer-clerk", () => ({
  customerClerkClient: {
    users: {
      getUserList: vi.fn(async ({ userId }: { userId: string[] }) => ({
        data: userId.map((id) => ({ id, firstName: `Name ${id}`, primaryEmailAddressId: "e", emailAddresses: [{ id: "e", emailAddress: `${id}@example.com` }], hasImage: false })),
      })),
    },
  },
  getCustomerEmail: vi.fn(async () => null),
  getCustomerName: vi.fn(async () => null),
}))

import { prisma } from "@/lib/prisma"
import { monthlyCampaignsPdf } from "@/lib/reports/monthly-report"
import { openSharedReport } from "@/lib/reports/share-links"
import { hashAccessToken } from "@/lib/support/support-token"

import { GET as readSettings, PUT as saveSettings } from "../org/report-settings/route"
import { GET as readFeedback, POST as answerFeedback } from "../../public/campaign-feedback/[token]/route"
import { GET as openPdf } from "../../public/campaign-reports/[token]/pdf/route"
import { GET as openReport } from "../../public/campaign-reports/[token]/route"
import { GET as campaignReport } from "./campaigns/[id]/route"
import { DELETE as revoke } from "./campaigns/[id]/share-links/[linkId]/route"
import { GET as list, POST as create } from "./campaigns/[id]/share-links/route"

const tag = `sh${Date.now()}`
const today = nairobiDay(new Date())
const day = (n: number) => new Date(Date.parse(today) + n * 86_400_000)
const req = (body?: unknown) => new Request("http://localhost/x", body === undefined ? {} : { method: "POST", body: JSON.stringify(body) })

describe.skipIf(!testDatabaseUrl())("report links, settings and feedback", { timeout: 60_000 }, () => {
  let orgA = 0
  let orgB = 0
  let campaignA = 0
  let linkedA = 0
  let campaignB = 0

  const idOf = (id: number) => ({ params: Promise.resolve({ id: String(id) }) })
  const tokenOf = (token: string) => ({ params: Promise.resolve({ token }) })
  const newLink = async () => {
    const res = await create(req(), idOf(campaignA))
    expect(res.status).toBe(201)
    const link = (await res.json()) as { id: number; url: string }
    return { ...link, token: link.url.split("/report/")[1]! }
  }
  const actAs = (orgId: number, permissions: string[] | "owner") => {
    acting.orgId = orgId
    acting.isOwner = permissions === "owner"
    acting.permissions = new Set(permissions === "owner" ? [] : permissions)
  }

  beforeAll(async () => {
    orgA = (await prisma.advertiserOrg.create({ data: { name: `${tag} A` } })).id
    orgB = (await prisma.advertiserOrg.create({ data: { name: `${tag} B` } })).id
    const role = await prisma.advertiserRole.create({ data: { org_id: orgA, name: "Admin", permissions: ["reports:read"] } })
    await prisma.advertiserMember.createMany({
      data: [
        { org_id: orgA, clerk_user_id: `${tag}_owner`, is_owner: true },
        { org_id: orgA, clerk_user_id: `${tag}_admin`, role_id: role.id },
        { org_id: orgA, clerk_user_id: `${tag}_plain` },
        { org_id: orgA, clerk_user_id: `${tag}_gone`, removed_at: new Date() },
        { org_id: orgB, clerk_user_id: `${tag}_other`, is_owner: true },
      ],
    })
    const base = { status: "approved", market: "CBD", budget_kes: 98765, starts_on: day(-5), ends_on: day(5), plays_booked: 1200, contact_email: `${tag}@contact.example`, contact_name: "Brian Contact" }
    campaignA = (await prisma.campaign.create({ data: { ...base, org_id: orgA, name: `${tag} Main`, clerk_user_id: `${tag}_owner` } })).id
    linkedA = (await prisma.campaign.create({ data: { ...base, org_id: orgA, name: `${tag} Extra`, plays_booked: 300, continues_campaign_id: campaignA, continues_mode: "add_budget" } })).id
    await prisma.campaign.create({ data: { ...base, org_id: orgA, name: `${tag} Draft`, status: "draft", continues_campaign_id: campaignA, continues_mode: "extend" } })
    campaignB = (await prisma.campaign.create({ data: { ...base, org_id: orgB, name: `${tag} Other` } })).id
    await prisma.walletTransaction.createMany({
      data: [
        { org_id: orgA, campaign_id: campaignA, kind: "spend", provider: "paystack", amount_kes: -4321, reference: `${tag}-1`, description: "x", occurred_at: day(-3) },
        { org_id: orgA, campaign_id: linkedA, kind: "spend", provider: "paystack", amount_kes: -679, reference: `${tag}-2`, description: "x", occurred_at: day(-3) },
      ],
    })
    await prisma.platformFlag.upsert({
      where: { key: "campaign_reports" },
      create: { key: "campaign_reports", enabled: true, first_enabled_at: new Date(), updated_by_email: tag },
      update: { enabled: true, first_enabled_at: new Date() },
    })
  })
  beforeEach(() => {
    vi.clearAllMocks()
    rateLimit.mockResolvedValue(null)
    acting.userId = `${tag}_owner`
    actAs(orgA, "owner")
  })
  afterAll(async () => {
    const orgs = [orgA, orgB]
    await prisma.auditEvent.deleteMany({ where: { actor_user_id: { startsWith: tag } } })
    await prisma.walletTransaction.deleteMany({ where: { reference: { startsWith: tag } } })
    await prisma.campaign.deleteMany({ where: { name: { startsWith: tag } } })
    await prisma.advertiserMember.deleteMany({ where: { org_id: { in: orgs } } })
    await prisma.advertiserRole.deleteMany({ where: { org_id: { in: orgs } } })
    await prisma.advertiserOrg.deleteMany({ where: { id: { in: orgs } } })
    await prisma.platformFlag.update({ where: { key: "campaign_reports" }, data: { enabled: false, first_enabled_at: null } })
    await prisma.$disconnect()
  })

  describe("share links", () => {
    it("shows one campaign, with no money, people or linked campaigns, and stores only a hash", async () => {
      const link = await newLink()
      const row = await prisma.reportShareLink.findUniqueOrThrow({ where: { id: link.id } })
      expect(row.token_hash).toBe(hashAccessToken(link.token))
      expect(Math.round((row.expires_at.getTime() - Date.now()) / 86_400_000)).toBe(30)

      const res = await openReport(req(), tokenOf(link.token))
      expect(res.status).toBe(200)
      expect(res.headers.get("x-robots-tag")).toContain("noindex")
      expect(res.headers.get("cache-control")).toBe("no-store")
      const body = await res.json()
      expect(Object.keys(body).sort()).toEqual(
        ["artwork", "asOf", "campaignName", "deliveryRate", "endsOn", "expiresAt", "format", "market", "orgName", "playsBooked", "playsDelivered", "startsOn"].sort(),
      )
      expect(body).toMatchObject({ campaignName: `${tag} Main`, playsBooked: 1200, playsDelivered: null, deliveryRate: null })
      expect(JSON.stringify(body)).not.toMatch(/Extra|98765|4321|contact|KES/i)

      // What the PDF is made from.
      const opened = await openSharedReport(req(), link.token, { pdf: true })
      expect(JSON.stringify(opened.data)).not.toMatch(/Extra|98765|4321|contact/i)
      const pdf = await openPdf(req(), tokenOf(link.token))
      expect(pdf.headers.get("content-type")).toBe("application/pdf")
      expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString()).toBe("%PDF")
    })

    it("stops when cancelled, expired, unapproved, switched off or the organization is deleted", async () => {
      const link = await newLink()
      const status = async () => [(await openReport(req(), tokenOf(link.token))).status, (await openPdf(req(), tokenOf(link.token))).status]
      const during = async (change: () => Promise<unknown>, undo: () => Promise<unknown>) => {
        await change()
        expect(await status()).toEqual([404, 404])
        await undo()
        expect((await status())[0]).toBe(200)
      }
      const row = (data: object) => () => prisma.reportShareLink.update({ where: { id: link.id }, data })
      const org = (deleted_at: Date | null) => () => prisma.advertiserOrg.update({ where: { id: orgA }, data: { deleted_at } })
      const campaign = (status: string) => () => prisma.campaign.update({ where: { id: campaignA }, data: { status } })
      const flag = (enabled: boolean) => () => prisma.platformFlag.update({ where: { key: "campaign_reports" }, data: { enabled } })
      await during(row({ expires_at: new Date(Date.now() - 1000) }), row({ expires_at: day(30) }))
      await during(org(new Date()), org(null))
      await during(campaign("cancelled"), campaign("approved"))
      await during(flag(false), flag(true))
      const gone = { params: Promise.resolve({ id: String(campaignA), linkId: String(link.id) }) }
      expect((await revoke(req(), gone)).status).toBe(200)
      expect(await status()).toEqual([404, 404])
      expect((await openReport(req(), tokenOf("guess"))).status).toBe(404)
    })

    it("is not found from another organization, and needs the right permission", async () => {
      const link = await newLink()
      actAs(orgB, "owner")
      expect((await list(req(), idOf(campaignA))).status).toBe(404)
      expect((await create(req(), idOf(campaignA))).status).toBe(404)
      expect((await revoke(req(), { params: Promise.resolve({ id: String(campaignA), linkId: String(link.id) }) })).status).toBe(404)
      // Their own campaign, our link.
      expect((await revoke(req(), { params: Promise.resolve({ id: String(campaignB), linkId: String(link.id) }) })).status).toBe(404)
      actAs(orgA, ["reports:read"])
      expect((await create(req(), idOf(campaignA))).status).toBe(403)
      const items = (await (await list(req(), idOf(campaignA))).json()).items as object[]
      expect(items.length).toBeGreaterThan(0)
      expect(JSON.stringify(items)).not.toMatch(/token|url|hash/)
      expect((await openReport(req(), tokenOf(link.token))).status).toBe(200)
    })

    it("isn't made for a campaign without dates", async () => {
      const { id } = await prisma.campaign.create({ data: { org_id: orgA, name: `${tag} No dates`, status: "approved" } })
      const res = await create(req(), idOf(id))
      expect(res.status).toBe(409)
      expect((await res.json()).error).toMatch(/no dates/)
      expect(await prisma.reportShareLink.count({ where: { campaign_id: id } })).toBe(0)
    })

    it("is rate limited", async () => {
      rateLimit.mockResolvedValue(new Response("{}", { status: 429 }))
      expect((await openReport(req(), tokenOf("x"))).status).toBe(429)
      expect((await openPdf(req(), tokenOf("x"))).status).toBe(429)
      expect((await readFeedback(req(), tokenOf("x"))).status).toBe(429)
    })
  })

  it("the signed-in report lists linked campaigns, adds plays and spend, never reach, and hides spend without billing access", async () => {
    const read = async () => (await campaignReport(new Request("http://localhost/v1/customer/reports/x?range=all"), idOf(campaignA))).json()
    const mine = await read()
    expect(mine.linked).toMatchObject([{ id: linkedA, playsBooked: 300, spentKes: 679 }])
    expect(mine.linkedTotals).toEqual({ playsBooked: 1500, spentKes: 5000 })
    actAs(orgA, ["reports:read"])
    const theirs = await read()
    expect(theirs.linked).toMatchObject([{ id: linkedA, playsBooked: 300, spentKes: null }])
    expect(theirs.linkedTotals).toEqual({ playsBooked: 1500, spentKes: null })
  })

  describe("report settings", () => {
    const put = (body: unknown) => saveSettings(req(body))

    it("starts with the owner and admins, then keeps what was chosen, even nobody", async () => {
      const first = await (await readSettings()).json()
      expect(first).toMatchObject({ configured: false, savedAt: null, monthly: [`${tag}_owner`, `${tag}_admin`], campaign: [`${tag}_owner`, `${tag}_admin`] })
      expect(first.members.map((m: { clerkUserId: string; canSeeMoney: boolean }) => [m.clerkUserId, m.canSeeMoney])).toEqual([
        [`${tag}_owner`, true], [`${tag}_admin`, false], [`${tag}_plain`, false],
      ])
      expect(await (await put({ monthly: [], campaign: [`${tag}_plain`] })).json()).toMatchObject({ configured: true, monthly: [], campaign: [`${tag}_plain`] })
    })

    it("refuses to replace lists that someone else saved meanwhile", async () => {
      const opened = await (await readSettings()).json()
      const mine = { monthly: [`${tag}_owner`], campaign: [`${tag}_plain`], savedAt: opened.savedAt }
      const answers = await Promise.all([put(mine), put({ ...mine, monthly: [`${tag}_admin`] })])
      expect(answers.map((a) => a.status).sort()).toEqual([200, 409])
      const now = await (await readSettings()).json()
      expect(now.savedAt).not.toBe(opened.savedAt)
      expect(now.monthly).toEqual([answers[0]!.status === 200 ? `${tag}_owner` : `${tag}_admin`])
      // With the lists as they are now, it goes through.
      expect((await put({ ...mine, savedAt: now.savedAt })).status).toBe(200)
    })

    it("refuses anyone who isn't on the team now, and changes nothing", async () => {
      for (const outsider of [`${tag}_gone`, `${tag}_other`, "someone@outside.example"]) {
        expect((await put({ monthly: [`${tag}_owner`, outsider], campaign: [] })).status).toBe(400)
      }
      expect(await (await readSettings()).json()).toMatchObject({ campaign: [`${tag}_plain`] })
      actAs(orgA, ["reports:read", "billing:read"])
      expect((await readSettings()).status).toBe(403)
      expect((await put({ monthly: [], campaign: [] })).status).toBe(403)
    })
  })

  it("a suspended organization's report links stop, and feedback links take no answer, until it is over", async () => {
    const link = await newLink()
    const token = `${tag}-suspended`
    await prisma.campaignFeedback.create({ data: { campaign_id: campaignA, recipient_key: `${tag}_suspended`, token_hash: hashAccessToken(token), expires_at: day(10) } })
    const suspension = await prisma.accountRestriction.create({
      data: { subject_type: "org", subject_id: String(orgA), kind: "suspend", reason: tag, public_message: "Unpaid invoices", created_by_clerk_id: "x", created_by_email: "x" },
    })
    try {
      expect([(await openReport(req(), tokenOf(link.token))).status, (await openPdf(req(), tokenOf(link.token))).status]).toEqual([404, 404])
      expect((await readFeedback(req(), tokenOf(token))).status).toBe(200)
      const refused = await answerFeedback(req({ score: 5 }), tokenOf(token))
      expect([refused.status, await refused.json()]).toEqual([409, { error: "We can't send this in right now. Please contact Admobi." }])
    } finally {
      await prisma.accountRestriction.delete({ where: { id: suspension.id } })
    }
    expect((await openReport(req(), tokenOf(link.token))).status).toBe(200)
    expect((await answerFeedback(req({ score: 5 }), tokenOf(token))).status).toBe(200)
  })

  describe("feedback", () => {
    let n = 0
    const request = async (over: object = {}) => {
      n += 1
      const token = `${tag}-token-${n}`
      await prisma.campaignFeedback.create({ data: { campaign_id: campaignA, recipient_key: `${tag}_${n}`, token_hash: hashAccessToken(token), expires_at: day(10), ...over } })
      return token
    }

    it("takes one answer, even from two at once, and opening the link records nothing", async () => {
      const token = await request()
      expect(await (await readFeedback(req(), tokenOf(token))).json()).toEqual({ campaignName: `${tag} Main`, answered: false })
      const both = await Promise.all([answerFeedback(req({ score: 5 }), tokenOf(token)), answerFeedback(req({ score: 4 }), tokenOf(token))])
      expect(both.map((r) => r.status).sort()).toEqual([200, 409])
      const saved = await prisma.campaignFeedback.findUniqueOrThrow({ where: { token_hash: hashAccessToken(token) } })
      expect((await answerFeedback(req({ score: 1 }), tokenOf(token))).status).toBe(409)
      expect(await prisma.campaignFeedback.findUniqueOrThrow({ where: { token_hash: hashAccessToken(token) } })).toEqual(saved)
      expect(alertOps).not.toHaveBeenCalled()
      expect(await (await readFeedback(req(), tokenOf(token))).json()).toMatchObject({ answered: true })
    })

    it("alerts ops about a 1 or 2, not a 3", async () => {
      await answerFeedback(req({ score: 3 }), tokenOf(await request()))
      expect(alertOps).not.toHaveBeenCalled()
      await answerFeedback(req({ score: 2, comment: "Too dim" }), tokenOf(await request()))
      await vi.waitFor(() => expect(alertOps).toHaveBeenCalledTimes(1))
      expect(alertOps.mock.calls[0]).toEqual([campaignA, expect.stringContaining("Low score"), expect.stringContaining("Too dim")])
    })

    it("refuses bad scores, expired links and unknown ones", async () => {
      const token = await request()
      for (const body of [{ score: 0 }, { score: 6 }, { score: 2.5 }, {}, { score: 3, comment: "x".repeat(1001) }, { score: 3, extra: 1 }]) {
        expect((await answerFeedback(req(body), tokenOf(token))).status).toBe(400)
      }
      const old = await request({ expires_at: new Date(Date.now() - 1000) })
      expect((await readFeedback(req(), tokenOf(old))).status).toBe(404)
      expect((await answerFeedback(req({ score: 3 }), tokenOf(old))).status).toBe(404)
      expect((await answerFeedback(req({ score: 3 }), tokenOf("guess"))).status).toBe(404)
    })
  })

  it("makes the monthly campaign PDF, with characters its font lacks", async () => {
    const pdf = await monthlyCampaignsPdf("Sunrise 🌅 Foods", "2026-12", [{ name: "Łódź – launch 🚕", startsOn: "2026-12-28", endsOn: "2027-01-04", playsBooked: null }])
    expect(Buffer.from(pdf).subarray(0, 4).toString()).toBe("%PDF")
    expect(Buffer.from(await monthlyCampaignsPdf("Quiet", "2026-12", [])).subarray(0, 4).toString()).toBe("%PDF")
  })
})
