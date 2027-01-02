import type { Prisma } from "@prisma/client"
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"

const expo = vi.hoisted(() => vi.fn())
const email = vi.hoisted(() => vi.fn())
const contacts = vi.hoisted(() => vi.fn())
const clerkUsers = vi.hoisted(() => vi.fn())
vi.mock("@/lib/push/expo-push", async () => ({
  ...(await vi.importActual<typeof import("@/lib/push/expo-push")>("@/lib/push/expo-push")),
  sendExpoPushMessages: expo,
}))
vi.mock("@/lib/email/send-email", () => ({ sendEmail: email }))
vi.mock("@/lib/notifications/contacts", () => ({ resolveContacts: contacts }))
vi.mock("@/lib/realtime", async () => ({ ...(await vi.importActual<object>("@/lib/realtime")), publishLive: vi.fn() }))
vi.mock("@/lib/customer/customer-clerk", () => ({
  customerClerkClient: { users: { getUserList: clerkUsers } },
  getCustomerEmail: vi.fn(async () => null),
  getCustomerName: vi.fn(async () => null),
}))

import { prisma } from "@/lib/prisma"
import { hashAccessToken } from "@/lib/support/support-token"

import { feedbackToken, runLifecycleDaily } from "./lifecycle-messages"

const tag = `lc${Date.now()}`
/** 08:30 in Nairobi on a day far from any other data in the database. */
const at = (day: string, time = "05:30") => new Date(`${day}T${time}:00Z`)
const date = (day: string) => new Date(`${day}T00:00:00Z`)
let n = 0

describe.skipIf(!testDatabaseUrl())("lifecycle messages", { timeout: 60_000 }, () => {
  let org = 0
  let owner = ""

  const launch = (day: string | null) =>
    prisma.platformFlag.upsert({
      where: { key: "lifecycle_messages" },
      create: { key: "lifecycle_messages", enabled: day !== null, first_enabled_at: day ? at(day) : null, updated_by_email: tag },
      update: { enabled: day !== null, first_enabled_at: day ? at(day) : null },
    })
  const campaign = (starts: string, ends: string, over: Partial<Prisma.CampaignUncheckedCreateInput> = {}) =>
    prisma.campaign.create({
      data: {
        name: `${tag} Launch`, org_id: org, clerk_user_id: owner, status: "approved", market: "CBD", reviewed_at: date("2030-12-01"), funded_at: date("2030-12-01"),
        plays_booked: 1200, starts_on: date(starts), ends_on: date(ends), ...over,
      },
    })
  const member = async (key: string, permissions: string[]) => {
    const role = await prisma.advertiserRole.create({ data: { org_id: org, name: `${tag}-${key}`, permissions } })
    return (await prisma.advertiserMember.create({ data: { org_id: org, clerk_user_id: `${owner}_${key}`, role_id: role.id } })).clerk_user_id
  }
  const kinds = async (of?: string) =>
    (await prisma.notificationSend.findMany({ where: { ...(of ? { clerk_user_id: of } : { org_id: org }), status: "sent" }, orderBy: { id: "asc" }, select: { kind: true, channel: true } }))
      .map((r) => `${r.kind}:${r.channel}`)
  const emailsTo = () => email.mock.calls.map((call) => call[0] as string)

  afterEach(() => void vi.useRealTimers())

  beforeEach(async () => {
    vi.clearAllMocks()
    vi.stubEnv("UNSUBSCRIBE_SECRET", "test-secret")
    n += 1
    owner = `${tag}_${n}`
    // Earlier tests' organizations must not be picked up by this one's run.
    await prisma.campaign.deleteMany({ where: { name: { startsWith: tag } } })
    await prisma.jobRun.deleteMany({ where: { started_at: { gte: date("2031-01-01") } } })
    org = (await prisma.advertiserOrg.create({ data: { name: `${tag} ${n}` } })).id
    await prisma.advertiserMember.create({ data: { org_id: org, clerk_user_id: owner, is_owner: true } })
    await prisma.customerPushToken.create({ data: { expo_push_token: `tok_${owner}`, clerk_user_id: owner } })
    await launch("2031-01-01")
    expo.mockImplementation(async (messages: { to: string }[]) => ({ outcomes: messages.map((m) => ({ status: "queued", token: m.to, ticketId: `t_${m.to}` })), invalidTokens: [] }))
    email.mockResolvedValue({ success: true })
    contacts.mockImplementation(async (_audience: string, ids: string[]) => ({
      contacts: new Map(ids.map((id) => [id, { firstName: "Amina", email: `${id}@example.com` }])),
      failed: new Set(),
    }))
    clerkUsers.mockResolvedValue({ data: [] })
  })

  afterAll(async () => {
    vi.unstubAllEnvs()
    const mine = { clerk_user_id: { startsWith: tag } }
    const orgs = (await prisma.advertiserOrg.findMany({ where: { name: { startsWith: tag } }, select: { id: true } })).map((o) => o.id)
    await prisma.notificationSend.deleteMany({ where: { org_id: { in: orgs } } })
    await prisma.notificationPreference.deleteMany({ where: mine })
    await prisma.customerNotification.deleteMany({ where: mine })
    await prisma.customerPushToken.deleteMany({ where: mine })
    await prisma.pushTicket.deleteMany({ where: { expo_push_token: { contains: tag } } })
    await prisma.jobRun.deleteMany({ where: { started_at: { gte: date("2031-01-01") } } })
    await prisma.campaign.deleteMany({ where: { name: { startsWith: tag } } })
    await prisma.advertiserMember.deleteMany({ where: { org_id: { in: orgs } } })
    await prisma.advertiserRole.deleteMany({ where: { name: { startsWith: tag } } })
    await prisma.advertiserOrg.deleteMany({ where: { id: { in: orgs } } })
    await prisma.platformFlag.update({ where: { key: "lifecycle_messages" }, data: { enabled: false, first_enabled_at: null } })
    await prisma.$disconnect()
  })

  it("sends nothing while it is off", async () => {
    await launch(null)
    await campaign("2031-03-10", "2031-03-20")
    expect(await runLifecycleDaily(at("2031-03-10"))).toEqual({ off: true })
    expect(await kinds()).toEqual([])
  })

  it("sends old campaigns nothing when it is first switched on", async () => {
    await launch("2031-03-10")
    await campaign("2031-03-09", "2031-03-14") // started yesterday: no late "live"
    await campaign("2031-02-20", "2031-03-09") // finished yesterday
    await campaign("2031-02-20", "2031-03-05") // due for feedback
    await campaign("2030-12-20", "2031-01-05") // due for win-back, were it newer
    await runLifecycleDaily(at("2031-03-10"))
    expect(await kinds()).toEqual([])
    expect(await prisma.campaignFeedback.count({ where: { campaign: { org_id: org } } })).toBe(0)
  })

  it("tells people about the end of a campaign that was already running when it was switched on", async () => {
    await launch("2031-03-10")
    await campaign("2031-02-20", "2031-03-10")
    await campaign("2031-02-20", "2031-03-12")
    await runLifecycleDaily(at("2031-03-10"))
    expect(new Set((await kinds()).map((k) => k.split(":")[0]))).toEqual(new Set(["campaign_ending"]))
    await runLifecycleDaily(at("2031-03-11"))
    expect((await kinds()).filter((k) => k === "campaign_wrap_up:in_app")).toHaveLength(1)
    await runLifecycleDaily(at("2031-03-13"))
    expect((await kinds()).filter((k) => k === "campaign_feedback:email")).toHaveLength(1)
    expect((await kinds()).some((k) => k.startsWith("campaign_live"))).toBe(false)
  })

  it("follows a campaign from its first day to feedback, each message once, however often it runs", async () => {
    await campaign("2031-03-10", "2031-03-20")
    const day = async (d: string) => {
      const before = (await kinds()).length
      await Promise.all([runLifecycleDaily(at(d)), runLifecycleDaily(at(d))])
      await runLifecycleDaily(at(d))
      return (await kinds()).slice(before).sort()
    }
    const all = (kind: string) => [`${kind}:email`, `${kind}:in_app`, `${kind}:push`]
    expect(await day("2031-03-09")).toEqual([])
    expect(await day("2031-03-10")).toEqual(all("campaign_live"))
    expect(email.mock.calls[0]![1]).toContain("Your campaign starts today")
    expect(await day("2031-03-11")).toEqual([])
    expect(await day("2031-03-16")).toEqual([])
    expect(await day("2031-03-17")).toEqual(all("campaign_ending"))
    expect(await day("2031-03-20")).toEqual([])
    // Their email comes with the report, from the other job.
    expect(await day("2031-03-21")).toEqual(["campaign_wrap_up:in_app", "campaign_wrap_up:push"])
    expect(await day("2031-03-22")).toEqual([])
    expect(await day("2031-03-23")).toEqual(all("campaign_feedback"))
    expect(await day("2031-03-27")).toEqual([])
  })

  it("uses the day in Nairobi, not UTC", async () => {
    await campaign("2031-03-10", "2031-03-20")
    await runLifecycleDaily(at("2031-03-09", "20:59"))
    expect(await kinds()).toEqual([])
    await runLifecycleDaily(at("2031-03-09", "21:00"))
    expect(await kinds()).toContain("campaign_live:email")
  })

  it("handles a one-day flight across a month end", async () => {
    await campaign("2031-03-31", "2031-03-31")
    await runLifecycleDaily(at("2031-03-31"))
    expect(await kinds()).toContain("campaign_live:email")
    await runLifecycleDaily(at("2031-04-01"))
    expect((await kinds()).filter((k) => !k.startsWith("campaign_live"))).toEqual(["campaign_wrap_up:in_app", "campaign_wrap_up:push"])
  })

  it("sends only the live message when a campaign is approved late", async () => {
    const c = await campaign("2031-03-01", "2031-03-12", { reviewed_at: at("2031-03-10", "04:00") })
    // The record of when "live" went uses the real clock.
    vi.useFakeTimers({ toFake: ["Date"], now: at("2031-03-10") })
    await runLifecycleDaily(at("2031-03-10"))
    await runLifecycleDaily(at("2031-03-10"))
    expect(new Set((await kinds()).map((k) => k.split(":")[0]))).toEqual(new Set(["campaign_live"]))
    // Approved again the next day: "live" has gone already, so it must not hold "ending soon" back.
    vi.setSystemTime(at("2031-03-11"))
    await prisma.campaign.update({ where: { id: c.id }, data: { reviewed_at: at("2031-03-11", "04:00") } })
    await runLifecycleDaily(at("2031-03-11"))
    expect((await kinds()).filter((k) => k.endsWith(":email"))).toEqual(["campaign_live:email", "campaign_ending:email"])
  })

  it("says it again for new dates, and not for the same dates approved again", async () => {
    const c = await campaign("2031-03-01", "2031-03-12")
    await runLifecycleDaily(at("2031-03-10"))
    await prisma.campaign.update({ where: { id: c.id }, data: { status: "changes_requested" } })
    await prisma.campaign.update({ where: { id: c.id }, data: { status: "approved" } })
    await runLifecycleDaily(at("2031-03-11"))
    expect((await kinds()).filter((k) => k === "campaign_ending:email")).toHaveLength(1)
    await prisma.campaign.update({ where: { id: c.id }, data: { ends_on: date("2031-03-22") } })
    await runLifecycleDaily(at("2031-03-12"))
    expect((await kinds()).filter((k) => k === "campaign_ending:email")).toHaveLength(1)
    await runLifecycleDaily(at("2031-03-20"))
    expect((await kinds()).filter((k) => k === "campaign_ending:email")).toHaveLength(2)
  })

  it("says nothing about a campaign that was cancelled, never ran, or is sample data", async () => {
    await campaign("2031-03-10", "2031-03-20", { status: "cancelled" })
    await campaign("2031-03-01", "2031-03-08", { reviewed_at: at("2031-03-09") })
    await campaign("2031-03-10", "2031-03-20", { notes: "[demo-seed]" })
    await runLifecycleDaily(at("2031-03-10"))
    expect(await kinds()).toEqual([])
  })

  it("doesn't email about a campaign cancelled while the run was under way", async () => {
    const c = await campaign("2031-03-10", "2031-03-20")
    // Pushes go before emails, so this lands between the two.
    expo.mockImplementationOnce(async (messages: { to: string }[]) => {
      await prisma.campaign.update({ where: { id: c.id }, data: { status: "cancelled" } })
      return { outcomes: messages.map((m) => ({ status: "queued", token: m.to, ticketId: "t" })), invalidTokens: [] }
    })
    await runLifecycleDaily(at("2031-03-10"))
    expect(email).not.toHaveBeenCalled()
  })

  it("skips removed members and people who can't see campaigns, and never puts two people on one email", async () => {
    const reader = await member("reader", ["campaigns:read"])
    await member("billing", ["billing:read"])
    const gone = await member("gone", ["campaigns:read"])
    await prisma.advertiserMember.update({ where: { clerk_user_id: gone }, data: { removed_at: new Date() } })
    await campaign("2031-03-10", "2031-03-20")
    await runLifecycleDaily(at("2031-03-10"))
    expect(emailsTo().sort()).toEqual([`${owner}@example.com`, `${reader}@example.com`].sort())
  })

  it("retries a failed email in the same run", async () => {
    await campaign("2031-03-10", "2031-03-20")
    email.mockRejectedValueOnce(new Error("Resend is down"))
    expect(await runLifecycleDaily(at("2031-03-10"))).toMatchObject({ email: 1, inbox: 1, push: 1, failed: 0 })
    expect(email).toHaveBeenCalledTimes(2)
  })

  describe("a run that lost messages is marked failed, with how many", () => {
    it("when an email fails twice, and not when the retry works", async () => {
      await campaign("2031-03-10", "2031-03-20")
      email.mockRejectedValue(new Error("Resend is down"))
      expect((await runLifecycleDaily(at("2031-03-10"))).failedSteps).toEqual(["1 message failed to send"])
      email.mockResolvedValue({ success: true })
      expect((await runLifecycleDaily(at("2031-03-10"))).failedSteps).toEqual([])
    })

    it("when time runs out before the emails, which the next run sends", async () => {
      await campaign("2031-03-10", "2031-03-20")
      vi.useFakeTimers({ toFake: ["Date"], now: at("2031-03-10") })
      expo.mockImplementationOnce(async (messages: { to: string }[]) => {
        vi.setSystemTime(at("2031-03-10", "05:35"))
        return { outcomes: messages.map((m) => ({ status: "queued", token: m.to, ticketId: "t" })), invalidTokens: [] }
      })
      expect(await runLifecycleDaily(at("2031-03-10"))).toMatchObject({ email: 0, failedSteps: ["1 message not reached in time"] })
      expect(await runLifecycleDaily(at("2031-03-10"))).toMatchObject({ email: 1, failedSteps: [] })
    })

    it("when UNSUBSCRIBE_SECRET is missing, counting feedback requests too", async () => {
      vi.stubEnv("UNSUBSCRIBE_SECRET", "")
      await campaign("2031-03-10", "2031-03-20")
      await campaign("2031-03-01", "2031-03-05")
      expect((await runLifecycleDaily(at("2031-03-10"))).failedSteps).toEqual([
        "1 feedback request skipped (UNSUBSCRIBE_SECRET isn't set)",
        "1 email held back (UNSUBSCRIBE_SECRET isn't set)",
      ])
    })
  })

  describe("linked campaigns", () => {
    it("doesn't say it ends soon or ask for feedback while an extension goes on", async () => {
      const first = await campaign("2031-03-01", "2031-03-12")
      await campaign("2031-03-13", "2031-03-25", { continues_campaign_id: first.id, continues_mode: "extend" })
      await runLifecycleDaily(at("2031-03-10"))
      await runLifecycleDaily(at("2031-03-15"))
      const sent = await kinds()
      expect(sent.some((k) => k.startsWith("campaign_ending") || k.startsWith("campaign_feedback"))).toBe(false)
    })

    it("sends one message for a campaign and its added budget that end together", async () => {
      const first = await campaign("2031-03-01", "2031-03-12")
      await campaign("2031-03-05", "2031-03-12", { continues_campaign_id: first.id, continues_mode: "add_budget" })
      for (const d of ["2031-03-10", "2031-03-13", "2031-03-15"]) await runLifecycleDaily(at(d))
      const sent = await kinds()
      for (const k of ["campaign_ending:email", "campaign_wrap_up:in_app", "campaign_feedback:email"]) expect(sent.filter((s) => s === k)).toHaveLength(1)
    })
  })

  describe("a customer without an account", () => {
    const contact = `${tag}@contact.example`
    const booked = { clerk_user_id: null, booked_by_ops_id: "ops_1", contact_email: contact, contact_name: "Brian" }

    it("gets live and wrap-up emails with a booking link, and nothing else", async () => {
      await campaign("2031-03-01", "2031-03-12", booked)
      for (const d of ["2031-03-01", "2031-03-10", "2031-03-13", "2031-03-15", "2031-05-20"]) await runLifecycleDaily(at(d))
      const mine = email.mock.calls.filter((call) => call[0] === contact)
      expect(mine.map((call) => (call[1] as string).split(":")[0])).toEqual(["Your campaign starts today", "Your campaign has finished"])
      for (const call of mine) {
        expect(call[2]).toContain("/booking/")
        expect(call[2]).not.toContain("KES")
        expect(call[3]).toMatchObject({ replyTo: "bookings@admobihq.com" })
      }
      expect(mine[1]![2]).toContain("measured yet")
    })

    it("gets one email, not two, when they are also a member, whatever case the address is in", async () => {
      clerkUsers.mockResolvedValue({ data: [{ id: owner, emailAddresses: [{ emailAddress: contact.toUpperCase() }] }] })
      await campaign("2031-03-01", "2031-03-12", booked)
      await runLifecycleDaily(at("2031-03-01"))
      expect(emailsTo()).toEqual([`${owner}@example.com`])
    })

    it("waits when Clerk can't say whether they are a member, and the run is marked failed", async () => {
      clerkUsers.mockRejectedValue(new Error("Clerk is down"))
      await campaign("2031-03-01", "2031-03-12", booked)
      expect(await runLifecycleDaily(at("2031-03-01"))).toMatchObject({ failedSteps: ["1 booking contact couldn't be checked"] })
      expect(emailsTo()).toEqual([`${owner}@example.com`])
      clerkUsers.mockResolvedValue({ data: [] })
      await runLifecycleDaily(at("2031-03-02"))
      expect(emailsTo()).toEqual([`${owner}@example.com`, contact])
    })
  })

  describe("when Clerk refuses addresses", () => {
    const book = (address: string) =>
      campaign("2031-03-01", "2031-03-12", { clerk_user_id: null, booked_by_ops_id: "ops_1", contact_email: address, contact_name: "Brian" })

    it("doesn't ask again about a contact who has had the message", async () => {
      await book(`${tag}.done@contact.example`)
      await runLifecycleDaily(at("2031-03-01"))
      expect(emailsTo()).toContain(`${tag}.done@contact.example`)
      clerkUsers.mockClear()
      clerkUsers.mockRejectedValue(new Error("Clerk is down"))
      expect((await runLifecycleDaily(at("2031-03-02"))).failedSteps).toEqual([])
      expect(clerkUsers).not.toHaveBeenCalled()
    })

    it("still asks once about the next hundred when the time for asking one by one ran out", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {})
      await prisma.advertiserMember.deleteMany({ where: { org_id: org } })
      for (let i = 0; i < 101; i += 1) await book(`${tag}.${i}@contact.example`)
      let now = Date.now()
      const clock = vi.spyOn(Date, "now").mockImplementation(() => now)
      clerkUsers.mockImplementation(async ({ emailAddress }: { emailAddress: string[] }) => {
        if (emailAddress.length > 1) throw new Error("no")
        now += 20_000
        return { data: [] }
      })
      const run = await runLifecycleDaily(at("2031-03-01")).finally(() => {
        clock.mockRestore()
        log.mockRestore()
      })
      expect(clerkUsers).toHaveBeenCalledTimes(1 + 3 + 1)
      expect(emailsTo()).toContain(`${tag}.100@contact.example`)
      expect(run.failedSteps).toEqual(["97 booking contacts couldn't be checked"])
    })

    it("gives up on a dead Clerk after three groups when the time for asking one by one ran out", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {})
      await prisma.advertiserMember.deleteMany({ where: { org_id: org } })
      for (let i = 0; i < 401; i += 1) await book(`${tag}.${i}@contact.example`)
      let now = Date.now()
      const clock = vi.spyOn(Date, "now").mockImplementation(() => now)
      clerkUsers.mockImplementation(async ({ emailAddress }: { emailAddress: string[] }) => {
        if (emailAddress.length > 1 || now - started >= 60_000) throw new Error("Clerk is down")
        now += 20_000
        return { data: [] }
      })
      const started = now
      const run = await runLifecycleDaily(at("2031-03-01")).finally(() => {
        clock.mockRestore()
        log.mockRestore()
      })
      // The first hundred and three of them alone, then three groups. The last one isn't asked about.
      expect(clerkUsers).toHaveBeenCalledTimes(1 + 3 + 3)
      expect(run.failedSteps).toEqual(["398 booking contacts couldn't be checked"])
    })

    it("stops asking one by one after a minute", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {})
      for (let i = 0; i < 8; i += 1) await book(`${tag}.${i}@contact.example`)
      let now = Date.now()
      const clock = vi.spyOn(Date, "now").mockImplementation(() => now)
      // Slow answers, not refusals, so three failures in a row never stop it.
      clerkUsers.mockImplementation(async ({ emailAddress }: { emailAddress: string[] }) => {
        if (emailAddress.length > 1) throw new Error("no")
        now += 20_000
        return { data: [] }
      })
      const run = await runLifecycleDaily(at("2031-03-01")).finally(() => {
        clock.mockRestore()
        log.mockRestore()
      })
      expect(clerkUsers).toHaveBeenCalledTimes(1 + 3)
      expect(run.failedSteps).toEqual(["5 booking contacts couldn't be checked"])
    })

    it("holds back only the refused one, and logs the campaign, never the address", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {})
      const bad = await book(`${tag}.bad@contact.example`)
      await book(`${tag}.good1@contact.example`)
      await book(`${tag}.good2@contact.example`)
      clerkUsers.mockImplementation(async ({ emailAddress }: { emailAddress: string[] }) => {
        if (emailAddress.some((e) => e.includes(".bad"))) throw new Error(`${emailAddress.join()} is invalid`)
        return { data: [] }
      })
      expect((await runLifecycleDaily(at("2031-03-01"))).failedSteps).toEqual(["1 booking contact couldn't be checked"])
      expect(emailsTo().filter((to) => to.includes("contact.example")).sort()).toEqual([`${tag}.good1@contact.example`, `${tag}.good2@contact.example`])
      const logged = log.mock.calls.flat().map((part) => (part instanceof Error ? part.message : String(part))).join(" ")
      log.mockRestore()
      expect(logged).toContain(String(bad.id))
      expect(logged).not.toContain("contact.example")
    })

    it("stops asking after a few failures in a row, for the whole run", async () => {
      for (let i = 0; i < 8; i += 1) await book(`${tag}.${i}@contact.example`)
      clerkUsers.mockRejectedValue(new Error("Clerk is down"))
      expect((await runLifecycleDaily(at("2031-03-01"))).failedSteps).toEqual(["8 booking contacts couldn't be checked"])
      expect(clerkUsers).toHaveBeenCalledTimes(4)
    })
  })

  it("stores the hash of a feedback link in campaign_feedback, and the email carries the link", async () => {
    const c = await campaign("2031-03-01", "2031-03-12")
    await runLifecycleDaily(at("2031-03-15"))
    const token = feedbackToken(c.id, owner)!
    expect(email.mock.calls.at(-1)![2]).toContain(`/feedback/${token}`)
    expect(await prisma.campaignFeedback.findMany({ where: { campaign_id: c.id } })).toMatchObject([{ token_hash: hashAccessToken(token), recipient_key: owner, submitted_at: null }])
  })

  it("still sends the rest when the feedback links can't be saved, and the feedback request on the next run", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    await campaign("2031-03-01", "2031-03-12")
    await campaign("2031-03-15", "2031-03-25")
    const save = vi.spyOn(prisma.campaignFeedback, "createMany").mockRejectedValueOnce(new Error("db down"))
    const types = async () => new Set((await kinds()).map((k) => k.split(":")[0]))
    const run = await runLifecycleDaily(at("2031-03-15"))
    save.mockRestore()
    expect(run.failedSteps).toEqual(["feedback requests"])
    expect(await types()).toEqual(new Set(["campaign_live", "campaign_wrap_up"]))
    expect((await runLifecycleDaily(at("2031-03-15"))).failedSteps).toEqual([])
    expect(await types()).toEqual(new Set(["campaign_live", "campaign_wrap_up", "campaign_feedback"]))
    log.mockRestore()
  })

  describe("weekly summary", () => {
    const ask = (id: string) => prisma.notificationPreference.create({ data: { audience: "customer", clerk_user_id: id, type: "weekly_summary", channel: "email", enabled: true } })
    const weekly = () => email.mock.calls.filter((call) => (call[1] as string).startsWith("Your week"))
    /** 2031-03-17 is a Monday. */
    const financeRan = () => prisma.jobRun.create({ data: { job: "finance_daily", trigger: "schedule", status: "ok", started_at: at("2031-03-16", "21:30"), finished_at: at("2031-03-16", "21:31"), summary: {} } })

    it("goes only to people who asked, once, and shows money only to those who may see it", async () => {
      const reader = await member("weekly", ["campaigns:read"])
      await member("silent", ["campaigns:read"])
      await ask(owner)
      await ask(reader)
      const c = await campaign("2031-03-10", "2031-03-30")
      await prisma.slotBooking.create({ data: { campaign_id: c.id, market: "CBD", day: date("2031-03-12"), daypart: "morning", plays: 77, units: 77 } })
      await prisma.walletTransaction.create({ data: { org_id: org, campaign_id: c.id, kind: "spend", provider: "paystack", amount_kes: -4321, reference: `${tag}-w`, description: "x", occurred_at: at("2031-03-12") } })
      await runLifecycleDaily(at("2031-03-17"))
      expect(weekly()).toEqual([]) // Sunday isn't charged yet
      await financeRan()
      await runLifecycleDaily(at("2031-03-17"))
      await runLifecycleDaily(at("2031-03-18"))
      expect(weekly().map((call) => call[0]).sort()).toEqual([`${owner}@example.com`, `${reader}@example.com`].sort())
      const html = (id: string) => weekly().find((call) => call[0] === `${id}@example.com`)![2] as string
      expect(html(owner)).toContain("4,321")
      expect(html(reader)).toContain("77")
      expect(html(reader)).not.toMatch(/KES|4,321/)
      await prisma.walletTransaction.deleteMany({ where: { reference: `${tag}-w` } })
    })

    const spend = (org_id: number, campaign_id: number, amount: number, ref: string) =>
      prisma.walletTransaction.create({ data: { org_id, campaign_id, kind: "spend", provider: "paystack", amount_kes: -amount, reference: `${tag}-${ref}`, description: "x", occurred_at: at("2031-03-12") } })

    it("gives each organization only its own campaigns and figures", async () => {
      const first = org
      const a = owner
      const a1 = await campaign("2031-03-10", "2031-03-30", { name: `${tag} Apple` })
      await campaign("2031-03-10", "2031-03-30", { name: `${tag} Apricot` })
      const b = `${owner}_b`
      org = (await prisma.advertiserOrg.create({ data: { name: `${tag} B` } })).id
      await prisma.advertiserMember.create({ data: { org_id: org, clerk_user_id: b, is_owner: true } })
      const b1 = await campaign("2031-03-10", "2031-03-30", { name: `${tag} Banana` })
      await spend(first, a1.id, 4321, "wa")
      await spend(org, b1.id, 8765, "wb")
      await ask(a)
      await ask(b)
      await financeRan()
      await runLifecycleDaily(at("2031-03-17"))
      const html = (id: string) => weekly().find((call) => call[0] === `${id}@example.com`)![2] as string
      for (const own of ["Apple", "Apricot", "4,321"]) expect(html(a)).toContain(own)
      expect(html(a)).not.toMatch(/Banana|8,765/)
      for (const own of ["Banana", "8,765"]) expect(html(b)).toContain(own)
      expect(html(b)).not.toMatch(/Apple|Apricot|4,321/)
      await prisma.walletTransaction.deleteMany({ where: { reference: { startsWith: tag } } })
    })

    it("lists every campaign that ran that week, also ones from before it was switched on", async () => {
      await launch("2031-03-14")
      await campaign("2031-02-01", "2031-03-12", { name: `${tag} EndedBefore` })
      await campaign("2031-02-01", "2031-04-12", { name: `${tag} Running` })
      await campaign("2031-02-01", "2031-03-09", { name: `${tag} WeekBefore` })
      await ask(owner)
      await financeRan()
      await runLifecycleDaily(at("2031-03-17"))
      const html = weekly()[0]![2] as string
      for (const name of ["EndedBefore", "Running"]) expect(html).toContain(name)
      expect(html).not.toContain("WeekBefore")
    })

    it("shows no money to someone who lost billing access while the run was under way", async () => {
      const reader = await member("demoted", ["campaigns:read", "billing:read"])
      await ask(owner)
      await ask(reader)
      await spend(org, (await campaign("2031-03-10", "2031-03-30")).id, 4321, "wd")
      await financeRan()
      email.mockImplementation(async (to: string) => {
        if (to === `${owner}@example.com`) await prisma.advertiserRole.updateMany({ where: { org_id: org }, data: { permissions: ["campaigns:read"] } })
        return { success: true }
      })
      await runLifecycleDaily(at("2031-03-17"))
      expect(weekly().map((call) => call[0])).toEqual([`${owner}@example.com`, `${reader}@example.com`])
      expect(weekly()[0]![2]).toContain("4,321")
      expect(weekly()[1]![2]).not.toMatch(/KES|4,321/)
      await prisma.walletTransaction.deleteMany({ where: { reference: { startsWith: tag } } })
    })

    it("is a failed step when Sunday's spend still isn't written on Tuesday", async () => {
      await ask(owner)
      await campaign("2031-03-10", "2031-03-30")
      expect((await runLifecycleDaily(at("2031-03-17"))).failedSteps).toEqual([])
      expect((await runLifecycleDaily(at("2031-03-18"))).failedSteps).toEqual(["1 weekly summary dropped (Sunday's spend isn't written)"])
    })

    it("says nothing when nothing ran, or on another day", async () => {
      await financeRan()
      await ask(owner)
      await campaign("2031-03-18", "2031-03-30")
      await runLifecycleDaily(at("2031-03-17"))
      await runLifecycleDaily(at("2031-03-26"))
      expect(weekly()).toEqual([])
    })
  })

  describe("win-back", () => {
    const winBacks = () => email.mock.calls.filter((call) => call[1] === "Ready for your next campaign?")

    it("goes 60 days after the last campaign, once, with an address that can receive replies", async () => {
      await campaign("2031-01-05", "2031-01-10")
      await runLifecycleDaily(at("2031-03-10"))
      expect(winBacks()).toHaveLength(0)
      await runLifecycleDaily(at("2031-03-11"))
      await runLifecycleDaily(at("2031-03-25"))
      expect(winBacks()).toHaveLength(1)
      expect(winBacks()[0]![3].replyTo).toBeTruthy()
    })

    it.each([["2031-01-10", 1], ["2031-01-11", 0]])("for a campaign that ended on 10 January and a launch on %s, goes to %i people", async (launchDay, people) => {
      await launch(launchDay)
      await campaign("2030-12-05", "2031-01-10")
      await runLifecycleDaily(at("2031-03-12"))
      expect(winBacks()).toHaveLength(people)
    })

    it.each([
      ["in review", { status: "submitted" }, "2031-05-01", "2031-05-09"],
      ["booked", {}, "2031-05-01", "2031-05-09"],
      ["finished later", {}, "2031-02-01", "2031-02-09"],
    ])("doesn't go while another campaign is %s", async (_label, over, starts, ends) => {
      await campaign("2031-01-05", "2031-01-10")
      await campaign(starts, ends, over)
      await runLifecycleDaily(at("2031-03-12"))
      expect(winBacks()).toHaveLength(0)
    })

    it("doesn't go to someone who had one in the last 90 days, or who turned it off", async () => {
      await campaign("2031-01-05", "2031-01-10")
      const quiet = await member("quiet", ["campaigns:write"])
      await prisma.notificationPreference.create({ data: { audience: "customer", clerk_user_id: quiet, type: "win_back", channel: "email", enabled: false } })
      await prisma.notificationSend.create({
        data: { dedupe_key: `${tag}-old`, kind: "reengagement", channel: "email", audience: "customer", clerk_user_id: owner, org_id: org, status: "sent", attempts: 1, claimed_at: at("2031-01-01"), sent_at: at("2031-01-01") },
      })
      await runLifecycleDaily(at("2031-03-12"))
      expect(winBacks()).toHaveLength(0)
    })
  })
})
