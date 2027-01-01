import type { Prisma } from "@prisma/client"
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"

const email = vi.hoisted(() => vi.fn())
const contacts = vi.hoisted(() => vi.fn())
const renderPdf = vi.hoisted(() => vi.fn())
vi.mock("@/lib/email/send-email", () => ({ sendEmail: email }))
vi.mock("@/lib/notifications/contacts", () => ({ resolveContacts: contacts }))
vi.mock("@/lib/realtime", async () => ({ ...(await vi.importActual<object>("@/lib/realtime")), publishLive: vi.fn() }))
vi.mock("@/lib/push/expo-push", async () => ({ ...(await vi.importActual<object>("@/lib/push/expo-push")), sendExpoPushMessages: vi.fn() }))
// The PDF's own words, as text, so a test can look for money in it.
vi.mock("@/lib/pdf/render-pdf", () => ({ renderPdf }))

import { prisma } from "@/lib/prisma"

import { runReportsDaily } from "./report-emails"

const tag = `rr${Date.now()}`
/** 09:30 in Nairobi. */
const at = (day: string, time = "06:30") => new Date(`${day}T${time}:00Z`)
const date = (day: string) => new Date(`${day}T00:00:00Z`)
let n = 0

describe.skipIf(!testDatabaseUrl())("report emails", { timeout: 60_000 }, () => {
  let org = 0
  let owner = ""

  const launch = (day: string | null) =>
    prisma.platformFlag.upsert({
      where: { key: "campaign_reports" },
      create: { key: "campaign_reports", enabled: day !== null, first_enabled_at: day ? at(day) : null, updated_by_email: tag },
      update: { enabled: day !== null, first_enabled_at: day ? at(day) : null },
    })
  const campaign = (starts: string, ends: string, over: Partial<Prisma.CampaignUncheckedCreateInput> = {}) =>
    prisma.campaign.create({
      data: {
        name: `${tag} Launch`, org_id: org, clerk_user_id: owner, status: "approved", market: "CBD", reviewed_at: date("2030-12-01"),
        plays_booked: 1200, starts_on: date(starts), ends_on: date(ends), ...over,
      },
    })
  const ledger = (day: string, kind: string, amount: number, over: Partial<Prisma.WalletTransactionUncheckedCreateInput> = {}) => {
    n += 1
    return prisma.walletTransaction.create({ data: { org_id: org, kind, provider: "paystack", amount_kes: amount, reference: `${tag}-${n}`, description: kind, occurred_at: at(day), ...over } })
  }
  const member = async (key: string, permissions: string[], name = `${tag}-${key}`) => {
    const role = await prisma.advertiserRole.create({ data: { org_id: org, name, permissions } })
    return (await prisma.advertiserMember.create({ data: { org_id: org, clerk_user_id: `${owner}_${key}`, role_id: role.id } })).clerk_user_id
  }
  const choose = async (monthly: string[], forCampaign: string[]) => {
    await prisma.advertiserOrg.update({ where: { id: org }, data: { report_recipients_set_at: new Date() } })
    await prisma.orgReportRecipient.createMany({
      data: [...monthly.map((clerk_user_id) => ({ org_id: org, clerk_user_id, kind: "monthly" })), ...forCampaign.map((clerk_user_id) => ({ org_id: org, clerk_user_id, kind: "campaign" }))],
    })
  }
  const financeRan = (day: string, over: object = {}) =>
    prisma.jobRun.create({ data: { job: "finance_daily", trigger: "schedule", status: "ok", started_at: at(day, "00:30"), finished_at: at(day, "00:31"), summary: {}, ...over } })
  /** Everything one person was sent: subject, body and the text of each PDF. */
  const sentTo = (id: string) =>
    email.mock.calls.filter((call) => call[0] === `${id}@example.com`).map((call) => {
      const files = (call[3].attachments as { filename: string; content: string }[]).map((f) => ({ name: f.filename, text: Buffer.from(f.content, "base64").toString() }))
      return { subject: call[1] as string, html: call[2] as string, files, all: `${call[1]} ${call[2]} ${files.map((f) => `${f.name} ${f.text}`).join(" ")}` }
    })

  beforeEach(async () => {
    vi.clearAllMocks()
    vi.stubEnv("UNSUBSCRIBE_SECRET", "test-secret")
    n += 1
    owner = `${tag}_${n}`
    await prisma.walletTransaction.deleteMany({ where: { reference: { startsWith: tag } } })
    await prisma.campaign.deleteMany({ where: { name: { startsWith: tag } } })
    await prisma.jobRun.deleteMany({ where: { started_at: { gte: date("2031-01-01") } } })
    org = (await prisma.advertiserOrg.create({ data: { name: `${tag} ${n}` } })).id
    await prisma.advertiserMember.create({ data: { org_id: org, clerk_user_id: owner, is_owner: true } })
    await launch("2031-01-10")
    email.mockResolvedValue({ success: true })
    renderPdf.mockImplementation(async (element: { props: object }) => new TextEncoder().encode(JSON.stringify({ ...element.props, company: null })))
    contacts.mockImplementation(async (_audience: string, ids: string[]) => ({
      contacts: new Map(ids.map((id) => [id, { firstName: "Amina", email: `${id}@example.com` }])),
      failed: new Set(),
    }))
  })

  afterAll(async () => {
    vi.unstubAllEnvs()
    const orgs = (await prisma.advertiserOrg.findMany({ where: { name: { startsWith: tag } }, select: { id: true } })).map((o) => o.id)
    await prisma.notificationSend.deleteMany({ where: { org_id: { in: orgs } } })
    await prisma.notificationPreference.deleteMany({ where: { clerk_user_id: { startsWith: tag } } })
    await prisma.walletTransaction.deleteMany({ where: { reference: { startsWith: tag } } })
    await prisma.campaign.deleteMany({ where: { name: { startsWith: tag } } })
    await prisma.jobRun.deleteMany({ where: { started_at: { gte: date("2031-01-01") } } })
    await prisma.advertiserMember.deleteMany({ where: { org_id: { in: orgs } } })
    await prisma.advertiserRole.deleteMany({ where: { name: { startsWith: tag } } })
    await prisma.advertiserRole.deleteMany({ where: { org_id: { in: orgs } } })
    await prisma.advertiserOrg.deleteMany({ where: { id: { in: orgs } } })
    await prisma.platformFlag.update({ where: { key: "campaign_reports" }, data: { enabled: false, first_enabled_at: null } })
    await prisma.$disconnect()
  })

  it("sends nothing while it is off, and nothing about old campaigns or months when it is switched on", async () => {
    await campaign("2031-03-01", "2031-03-30")
    await campaign("2031-02-01", "2031-02-10")
    await ledger("2031-02-05", "top_up", 5000)
    await financeRan("2031-04-01")
    await launch(null)
    expect(await runReportsDaily(at("2031-04-01"))).toEqual({ off: true })
    await launch("2031-04-01")
    await runReportsDaily(at("2031-04-01"))
    expect(email).not.toHaveBeenCalled()
  })

  describe("after a campaign", () => {
    it("sends the report the day after, once, one email each, with the plan in place of unmeasured delivery", async () => {
      const admin = await member("admin", ["reports:read", "billing:read"], "Admin")
      await member("member", ["reports:read"])
      const c = await campaign("2031-03-01", "2031-03-12")
      await ledger("2031-03-05", "spend", -4321, { campaign_id: c.id })
      await runReportsDaily(at("2031-03-12"))
      expect(email).not.toHaveBeenCalled()
      await Promise.all([runReportsDaily(at("2031-03-13")), runReportsDaily(at("2031-03-13"))])
      await runReportsDaily(at("2031-03-14"))
      expect(email.mock.calls.map((call) => call[0]).sort()).toEqual([`${owner}@example.com`, `${admin}@example.com`].sort())
      const [mine] = sentTo(owner)
      expect(mine!.html).toContain("measured yet")
      expect(mine!.html).toContain("1,200")
      expect(mine!.html).toContain("4,321")
      expect(mine!.files[0]!.text).toContain("4,321")
      expect(mine!.files[0]!.text).not.toContain("2020-01-01")
    })

    it("shows no money to a member without billing access, in the email or the PDF", async () => {
      const reader = await member("reader", ["reports:read", "campaigns:read"])
      await choose([], [owner, reader])
      const c = await campaign("2031-03-01", "2031-03-12", { budget_kes: 98765 })
      await ledger("2031-03-05", "spend", -4321, { campaign_id: c.id })
      await campaign("2031-03-02", "2031-03-12", { continues_campaign_id: c.id, continues_mode: "add_budget", budget_kes: 55555 })
      await runReportsDaily(at("2031-03-13"))
      expect(sentTo(owner)[0]!.all).toContain("4,321")
      expect(sentTo(reader)).toHaveLength(2)
      for (const mail of sentTo(reader)) expect(mail.all).not.toMatch(/KES|4,321|98,765|55,555/)
    })

    it("looks at billing access again when it sends", async () => {
      const reader = await member("demoted", ["billing:read"])
      await choose([], [owner, reader])
      await campaign("2031-03-01", "2031-03-12", { budget_kes: 98765 })
      email.mockImplementationOnce(async () => {
        await prisma.advertiserRole.updateMany({ where: { name: `${tag}-demoted`, org_id: org }, data: { permissions: [] } })
        return { success: true }
      })
      await runReportsDaily(at("2031-03-13"))
      expect(sentTo(reader)[0]!.all).not.toMatch(/KES|98,765/)
    })

    it("makes each PDF once, however many people get it", async () => {
      await member("a1", ["billing:read"], "Admin")
      await campaign("2031-03-01", "2031-03-12")
      await runReportsDaily(at("2031-03-13"))
      expect(email).toHaveBeenCalledTimes(2)
      expect(renderPdf).toHaveBeenCalledTimes(1)
    })

    it("tries again when the PDF fails", async () => {
      await campaign("2031-03-01", "2031-03-12")
      renderPdf.mockRejectedValueOnce(new Error("no font"))
      expect(await runReportsDaily(at("2031-03-13"))).toMatchObject({ email: 1, failed: 0 })
    })

    it("waits until the last day is charged", async () => {
      await campaign("2031-03-01", "2031-03-12", { funded_at: date("2031-02-01"), budget_kes: 1200 })
      expect(await runReportsDaily(at("2031-03-13"))).toMatchObject({ email: 0, waitingForSpend: 1 })
    })

    it("respects an empty list, a removed member, an opt-out, a deleted organization and sample data", async () => {
      const gone = await member("gone", ["billing:read"])
      await choose([], [gone])
      await prisma.advertiserMember.update({ where: { clerk_user_id: gone }, data: { removed_at: new Date() } })
      await campaign("2031-03-01", "2031-03-12")
      await runReportsDaily(at("2031-03-13"))
      await prisma.orgReportRecipient.create({ data: { org_id: org, clerk_user_id: owner, kind: "campaign" } })
      await ledger("2031-03-05", "top_up", 10, { is_demo: true })
      await runReportsDaily(at("2031-03-13"))
      await prisma.walletTransaction.deleteMany({ where: { org_id: org } })
      await prisma.advertiserOrg.update({ where: { id: org }, data: { deleted_at: new Date() } })
      await runReportsDaily(at("2031-03-13"))
      await prisma.advertiserOrg.update({ where: { id: org }, data: { deleted_at: null } })
      await prisma.notificationPreference.create({ data: { audience: "customer", clerk_user_id: owner, type: "campaign_reports", channel: "email", enabled: false } })
      await runReportsDaily(at("2031-03-13"))
      expect(email).not.toHaveBeenCalled()
    })
  })

  describe("monthly", () => {
    it("goes once after the month, with the wallet's own figures for those who may see them", async () => {
      const reader = await member("reader", ["reports:read"])
      await choose([owner, reader], [])
      await ledger("2031-02-20", "top_up", 10_000)
      const c = await campaign("2031-03-20", "2031-04-20")
      await ledger("2031-03-25", "spend", -2500, { campaign_id: c.id })
      await ledger("2031-03-26", "refund", 300, { campaign_id: c.id })
      // 23:30 in Nairobi on the 31st, and half past midnight on the 1st.
      await ledger("2031-03-31", "top_up", 1000, { occurred_at: at("2031-03-31", "20:30") })
      await ledger("2031-04-01", "top_up", 7777, { occurred_at: at("2031-03-31", "21:30") })
      await prisma.slotBooking.createMany({
        data: ["2031-03-31", "2031-04-01"].map((day, i) => ({ campaign_id: c.id, market: "CBD", day: date(day), daypart: "morning", plays: i ? 900 : 77, units: 1 })),
      })
      await financeRan("2031-04-01")
      await runReportsDaily(at("2031-04-01"))
      await runReportsDaily(at("2031-04-02"))
      const [mine, ...more] = sentTo(owner)
      expect(more).toEqual([])
      expect(mine!.files.map((f) => f.name)).toHaveLength(2)
      for (const figure of ["March 2031", "10,000", "2,500", "300", "8,800", ">77<"]) expect(mine!.html).toContain(figure)
      expect(mine!.html).not.toContain("7,777")
      const [theirs] = sentTo(reader)
      expect(theirs!.files).toHaveLength(1)
      expect(theirs!.html).toContain(">77<")
      expect(theirs!.all).not.toMatch(/KES|2,500|8,800|balance/i)
    })

    it("carries the balance through a month with no activity, and leaves out an organization with nothing at all", async () => {
      await ledger("2031-02-20", "top_up", 6400)
      await financeRan("2031-04-01")
      await runReportsDaily(at("2031-04-01"))
      expect(sentTo(owner)[0]!.html).toContain("6,400")
      email.mockClear()
      await ledger("2031-02-21", "adjustment", -6400)
      await financeRan("2031-05-01")
      await runReportsDaily(at("2031-05-01"))
      expect(email).not.toHaveBeenCalled()
    })

    it("waits for the month's finance run, gives up after the 5th, and says so", async () => {
      await ledger("2031-03-20", "top_up", 6400)
      // Died part way: it has no summary.
      await financeRan("2031-04-01", { summary: undefined, status: "failed" })
      expect(await runReportsDaily(at("2031-04-01"))).toMatchObject({ monthlyWaiting: true, failedSteps: [] })
      expect((await runReportsDaily(at("2031-04-05"))).failedSteps).toHaveLength(1)
      await financeRan("2031-04-05")
      await runReportsDaily(at("2031-04-06"))
      expect(email).not.toHaveBeenCalled()
      await runReportsDaily(at("2031-04-05"))
      expect(email).toHaveBeenCalledTimes(1)
    })
  })
})
