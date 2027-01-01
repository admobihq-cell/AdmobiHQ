import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"

const expo = vi.hoisted(() => vi.fn())
const email = vi.hoisted(() => vi.fn())
const contacts = vi.hoisted(() => vi.fn())
vi.mock("@/lib/push/expo-push", async () => ({
  ...(await vi.importActual<typeof import("@/lib/push/expo-push")>("@/lib/push/expo-push")),
  sendExpoPushMessages: expo,
}))
vi.mock("@/lib/email/send-email", () => ({ sendEmail: email }))
vi.mock("@/lib/notifications/contacts", () => ({ resolveContacts: contacts }))

import { fanOutCustomerCampaignNotice, notifyCustomerUsers } from "@/lib/advertiser/advertiser-notify"
import { notifyDriver } from "@/lib/driver/notify-driver"
import { prisma } from "@/lib/prisma"

import { claimSends, sendKey, sendNotices, settleSends, type Notice } from "./send-once"
import { readUnsubscribeToken } from "./unsubscribe"

const tag = `so${Date.now()}`
let n = 0

describe.skipIf(!testDatabaseUrl())("sendNotices", { timeout: 30_000 }, () => {
  let user = ""
  let subject = ""

  const notice = (over: Partial<Notice> = {}): Notice => ({
    kind: "campaign_live",
    subject,
    audience: "customer",
    clerkUserId: user,
    inbox: { title: "It's live", body: "Your campaign starts today", href: "/campaigns/1" },
    push: { title: "It's live", body: "Your campaign starts today", href: "/campaigns/1" },
    email: { build: async () => ({ subject: "It's live", html: "<html><body>Hi</body></html>" }) },
    ...over,
  })
  const row = (channel: "in_app" | "push" | "email", of: Notice = notice()) =>
    prisma.notificationSend.findUnique({ where: { dedupe_key: sendKey(of, channel) } })
  const inbox = () => prisma.customerNotification.count({ where: { clerk_user_id: user } })
  const turnOff = (type: string, channel: string, audience = "customer") =>
    prisma.notificationPreference.create({ data: { audience, clerk_user_id: user, type, channel, enabled: false } })
  const restrict = (kind: string, ends_at: Date | null = null, subject_type = "customer", subject_id = user) =>
    prisma.accountRestriction.create({
      data: { subject_type, subject_id, kind, reason: "test", ends_at, created_by_clerk_id: tag, created_by_email: "ops@admobihq.com" },
    })

  beforeEach(async () => {
    vi.clearAllMocks()
    vi.stubEnv("UNSUBSCRIBE_SECRET", "test-secret")
    n += 1
    user = `${tag}_${n}`
    subject = `campaign:${tag}:${n}`
    await prisma.customerPushToken.create({ data: { expo_push_token: `tok_${user}`, clerk_user_id: user } })
    expo.mockImplementation(async (messages: { to: string }[]) => ({
      outcomes: messages.map((m) => ({ status: "queued", token: m.to, ticketId: `t_${m.to}` })),
      invalidTokens: [],
    }))
    email.mockResolvedValue({ success: true })
    contacts.mockImplementation(async (_audience: string, ids: string[]) => ({
      contacts: new Map(ids.map((id) => [id, { firstName: "Amina", email: `${id}@example.com` }])),
      failed: new Set(),
    }))
  })

  afterAll(async () => {
    vi.unstubAllEnvs()
    const mine = { clerk_user_id: { startsWith: tag } }
    await prisma.notificationSend.deleteMany({ where: { dedupe_key: { contains: tag } } })
    await prisma.notificationPreference.deleteMany({ where: mine })
    await prisma.customerNotification.deleteMany({ where: mine })
    await prisma.driverNotification.deleteMany({ where: mine })
    await prisma.customerPushToken.deleteMany({ where: mine })
    await prisma.driverPushToken.deleteMany({ where: mine })
    await prisma.pushTicket.deleteMany({ where: { expo_push_token: { contains: tag } } })
    await prisma.accountRestriction.deleteMany({ where: { created_by_clerk_id: tag } })
    await prisma.advertiserMember.deleteMany({ where: mine })
    await prisma.advertiserOrg.deleteMany({ where: { name: { startsWith: tag } } })
    await prisma.$disconnect()
  })

  it("sends each channel once, however often it runs", async () => {
    expect(await sendNotices([notice()])).toMatchObject({ inbox: 1, push: 1, email: 1, failed: 0 })
    expect(await sendNotices([notice(), notice()])).toMatchObject({ inbox: 0, push: 0, email: 0, failed: 0 })
    expect([await inbox(), expo.mock.calls.length, email.mock.calls.length]).toEqual([1, 1, 1])
    expect(await row("email")).toMatchObject({ status: "sent", attempts: 1, sent_at: expect.any(Date) })
  })

  it("sends once when two runs start together", async () => {
    await Promise.all([sendNotices([notice()]), sendNotices([notice()]), sendNotices([notice()])])
    expect([await inbox(), expo.mock.calls.length, email.mock.calls.length]).toEqual([1, 1, 1])
  })

  it("retries a failure, and gives up after three", async () => {
    email.mockRejectedValue(new Error("Resend is down"))
    for (let i = 0; i < 5; i += 1) await sendNotices([notice()])
    expect(email).toHaveBeenCalledTimes(3)
    expect(await row("email")).toMatchObject({ status: "failed", attempts: 3, error: "Resend is down", sent_at: null })
    expect(await inbox()).toBe(1)
  })

  it("retries a failed push without repeating the email", async () => {
    expo.mockResolvedValueOnce({ outcomes: [{ status: "error", token: `tok_${user}`, errorCode: "RequestFailed" }], invalidTokens: [] })
    expect(await sendNotices([notice()])).toMatchObject({ push: 0, email: 1, failed: 1 })
    expect((await row("push"))?.status).toBe("failed")
    expect(await sendNotices([notice()])).toMatchObject({ push: 1, email: 0, failed: 0 })
  })

  it("takes over a claim only after 15 minutes, and then ignores the old run", async () => {
    const entry = { key: sendKey(notice(), "email"), kind: "campaign_live", channel: "email" as const, audience: "customer" as const, clerkUserId: user }
    const first = await claimSends([entry])
    expect(first.size).toBe(1)
    await prisma.notificationSend.update({ where: { dedupe_key: entry.key }, data: { claimed_at: new Date(Date.now() - 14 * 60_000) } })
    expect((await claimSends([entry])).size).toBe(0)
    await prisma.notificationSend.update({ where: { dedupe_key: entry.key }, data: { claimed_at: new Date(Date.now() - 16 * 60_000) } })
    const second = await claimSends([entry])
    expect(second.get(entry.key)).toBe(2)
    await settleSends([{ key: entry.key, attempt: first.get(entry.key)! }], "failed", "late")
    expect((await row("email"))?.status).toBe("claimed")
    await settleSends([{ key: entry.key, attempt: 2 }], "sent")
    expect((await row("email"))?.status).toBe("sent")
  })

  it("keeps the inbox row but not the email or push for someone who opted out", async () => {
    await turnOff("campaign_updates", "email")
    await turnOff("campaign_updates", "push")
    expect(await sendNotices([notice()])).toMatchObject({ inbox: 1, push: 0, email: 0, skipped: 2 })
    expect(await row("email")).toMatchObject({ status: "skipped" })
    // Turning it back on doesn't bring out old messages.
    await prisma.notificationPreference.deleteMany({ where: { clerk_user_id: user } })
    expect(await sendNotices([notice()])).toMatchObject({ push: 0, email: 0 })
  })

  it("treats the wrap-up email as the campaign report, but not its push", async () => {
    await turnOff("campaign_reports", "email")
    expect(await sendNotices([notice({ kind: "campaign_wrap_up" })])).toMatchObject({ push: 1, email: 0, skipped: 1 })
  })

  it("always sends always-on messages, without an unsubscribe link or the secret", async () => {
    vi.stubEnv("UNSUBSCRIBE_SECRET", "")
    await restrict("ban")
    expect(await sendNotices([notice({ kind: "role_changed" })])).toMatchObject({ inbox: 1, push: 1, email: 1, skipped: 0 })
    const [, , html, options] = email.mock.calls[0]!
    expect(html).not.toContain("unsubscribe")
    expect(options.headers).toBeUndefined()
  })

  it("holds optional email back, visibly, until the secret is set", async () => {
    vi.stubEnv("UNSUBSCRIBE_SECRET", " ")
    expect(await sendNotices([notice()])).toMatchObject({ inbox: 1, push: 1, email: 0, emailsHeldNoUnsubscribeSecret: 1 })
    expect(await row("email")).toBeNull()
    vi.stubEnv("UNSUBSCRIBE_SECRET", "test-secret")
    expect(await sendNotices([notice()])).toMatchObject({ email: 1, emailsHeldNoUnsubscribeSecret: 0 })
  })

  it("puts a working unsubscribe link and headers in optional email, keyed by the ledger key", async () => {
    await sendNotices([notice({ email: { replyTo: "help@admobihq.com", build: async (c) => ({ subject: `Hi ${c.firstName}`, html: "<body>x</body>", attachments: [{ filename: "a.pdf", content: "eA==" }] }) } })])
    const [to, title, html, options] = email.mock.calls[0]!
    expect([to, title]).toEqual([`${user}@example.com`, "Hi Amina"])
    expect(options).toMatchObject({
      idempotencyKey: sendKey(notice(), "email"),
      replyTo: "help@admobihq.com",
      attachments: [{ filename: "a.pdf", content: "eA==" }],
      headers: { "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    })
    const token = /\/unsubscribe\/([^"]+)"/.exec(html)![1]!
    expect(options.headers["List-Unsubscribe"]).toContain(`/v1/public/unsubscribe/${token}>`)
    expect(readUnsubscribeToken(token)).toEqual({ audience: "customer", clerkUserId: user, type: "campaign_updates" })
  })

  it("sends nothing optional to a banned person, but does once a suspension has ended", async () => {
    await restrict("ban")
    expect(await sendNotices([notice()])).toMatchObject({ inbox: 0, push: 0, email: 0, skipped: 3 })
    await prisma.accountRestriction.deleteMany({ where: { subject_id: user } })
    await restrict("suspend", new Date(Date.now() - 1000))
    expect(await sendNotices([notice({ subject: `${subject}:b` })])).toMatchObject({ inbox: 1, push: 1, email: 1 })
  })

  it("writes to someone without an account about their own booking only", async () => {
    const guest = { clerkUserId: null, emailTo: `Guest-${tag}@Example.com` }
    expect(await sendNotices([notice(guest)])).toMatchObject({ inbox: 0, push: 0, email: 1 })
    expect(email.mock.calls[0]![2]).not.toContain("unsubscribe")
    expect(sendKey(notice(guest), "email")).not.toContain("Guest")
    expect(await sendNotices([notice({ ...guest, emailTo: guest.emailTo.toLowerCase() })])).toMatchObject({ email: 0 })
    expect(await sendNotices([notice({ ...guest, kind: "reengagement" })])).toMatchObject({ email: 0, skipped: 1 })
    expect(contacts).not.toHaveBeenCalled()
  })

  it("records a Clerk outage as failed, and a missing address as skipped", async () => {
    contacts.mockResolvedValueOnce({ contacts: new Map(), failed: new Set([user]) })
    expect(await sendNotices([notice()])).toMatchObject({ email: 0, failed: 1 })
    contacts.mockResolvedValueOnce({ contacts: new Map(), failed: new Set() })
    expect(await sendNotices([notice()])).toMatchObject({ email: 0, failed: 0, skipped: 1 })
    expect((await row("email"))?.status).toBe("skipped")
  })

  it("fails one person, not the whole run, when their email can't be made", async () => {
    const bad = notice({ email: { build: async () => { throw new Error("bad template") } } })
    const good = notice({ subject: `${subject}:other` })
    expect(await sendNotices([bad, good])).toMatchObject({ inbox: 2, email: 1, failed: 1 })
  })

  it("sends to many people without a lookup per person, and stops at the deadline", async () => {
    const many = Array.from({ length: 45 }, (_, i) => notice({ clerkUserId: `${user}_${i}` }))
    expect(await sendNotices(many)).toMatchObject({ inbox: 45, push: 0, email: 45, skipped: 45 })
    expect(contacts).toHaveBeenCalledTimes(3)
    expect(await sendNotices([notice()], { stopAt: Date.now() - 1 })).toMatchObject({ email: 0, notReached: 1 })
    expect(await row("email")).toBeNull()
  })

  it("gives everyone their inbox note and push before any email, even if time runs out", async () => {
    const people = Array.from({ length: 25 }, (_, i) => `${user}_${i}`)
    await prisma.customerPushToken.createMany({ data: people.map((id) => ({ expo_push_token: `tok_${id}`, clerk_user_id: id })) })
    const many = people.map((clerkUserId) => notice({ clerkUserId }))
    const stopAt = Date.now() + 60_000
    const clock = vi.spyOn(Date, "now")
    email.mockImplementationOnce(async () => {
      clock.mockReturnValue(stopAt + 1)
      return { success: true }
    })
    try {
      expect(await sendNotices(many, { stopAt })).toMatchObject({ inbox: 25, push: 25, email: 1, failed: 0, notReached: 24 })
    } finally {
      clock.mockRestore()
    }
    expect(await sendNotices(many)).toMatchObject({ inbox: 0, push: 0, email: 24, notReached: 0 })
  })

  it("marks a message failed when its third attempt never finished", async () => {
    await sendNotices([notice()])
    const where = { dedupe_key: sendKey(notice(), "email") }
    await prisma.notificationSend.update({ where, data: { status: "claimed", attempts: 3, claimed_at: new Date() } })
    await sendNotices([notice()])
    expect((await row("email"))?.status).toBe("claimed")
    await prisma.notificationSend.update({ where, data: { claimed_at: new Date(Date.now() - 16 * 60_000) } })
    expect(await sendNotices([notice()])).toMatchObject({ email: 0 })
    expect(await row("email")).toMatchObject({ status: "failed", attempts: 3, error: expect.any(String) })
    expect(email).toHaveBeenCalledTimes(1)
  })

  it("doesn't count opted-out people as held back for the missing secret", async () => {
    vi.stubEnv("UNSUBSCRIBE_SECRET", "")
    await turnOff("campaign_updates", "email")
    expect(await sendNotices([notice()])).toMatchObject({ email: 0, skipped: 1, emailsHeldNoUnsubscribeSecret: 0 })
  })

  it("sends nothing optional about a suspended organization's booking to someone without an account", async () => {
    const org = await prisma.advertiserOrg.create({ data: { name: `${tag} Guest org` } })
    await restrict("suspend", null, "org", String(org.id))
    const guest = notice({ clerkUserId: null, emailTo: "guest@example.com", orgId: org.id })
    expect(await sendNotices([guest])).toMatchObject({ email: 0, skipped: 1 })
    expect(await row("email", guest)).toMatchObject({ status: "skipped", error: "Restricted" })
  })

  it("gives back the emails it had no time for, without using up an attempt", async () => {
    const two = [notice(), notice({ subject: `${subject}:late` })]
    const stopAt = Date.now() + 60_000
    const clock = vi.spyOn(Date, "now")
    email.mockImplementationOnce(async () => {
      clock.mockReturnValue(stopAt + 1)
      return { success: true }
    })
    try {
      expect(await sendNotices(two, { stopAt })).toMatchObject({ inbox: 2, email: 1, failed: 0, notReached: 1 })
    } finally {
      clock.mockRestore()
    }
    expect(await sendNotices(two)).toMatchObject({ inbox: 0, push: 0, email: 1 })
    expect(await row("email", two[1])).toMatchObject({ status: "sent", attempts: 1 })
  })

  it("drops what the caller says is no longer due, leaving no record", async () => {
    expect(await sendNotices([notice()], { recheck: async () => [] })).toMatchObject({ inbox: 0, email: 0 })
    expect(await row("in_app")).toBeNull()
  })

  it("gates only the push in the older senders", async () => {
    await turnOff("campaign_updates", "push")
    const input = { orgId: null, title: "t", body: "b", href: "/" }
    await notifyCustomerUsers([user], { ...input, type: "campaign_live" })
    await fanOutCustomerCampaignNotice({ ...input, fallbackUserId: user, type: "campaign_ending" })
    expect([await inbox(), expo.mock.calls.length]).toEqual([2, 0])
    await notifyCustomerUsers([user], { ...input, type: "refund_sent" })
    expect([await inbox(), expo.mock.calls.length]).toEqual([3, 1])

    await prisma.driverPushToken.create({ data: { expo_push_token: `dtok_${user}`, clerk_user_id: user } })
    await turnOff("holiday_greetings", "push", "driver")
    await notifyDriver(user, { type: "holiday_greeting", title: "t", body: "b", href: "/" })
    expect(expo).toHaveBeenCalledTimes(1)
    await notifyDriver(user, { type: "sos_message", title: "t", body: "b", href: "/" })
    expect(expo).toHaveBeenCalledTimes(2)
    expect(await prisma.driverNotification.count({ where: { clerk_user_id: user } })).toBe(2)
  })

  it("counts the members of a suspended organization as restricted", async () => {
    const org = await prisma.advertiserOrg.create({ data: { name: `${tag} Org` } })
    await prisma.advertiserMember.create({ data: { org_id: org.id, clerk_user_id: user, is_owner: true } })
    await restrict("suspend", null, "org", String(org.id))
    expect(await sendNotices([notice({ kind: "reengagement" })])).toMatchObject({ email: 0, skipped: 3 })
  })
})
