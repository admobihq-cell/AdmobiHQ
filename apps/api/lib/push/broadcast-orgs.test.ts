import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"

const sendExpoPushMessages = vi.fn()
const sendEmailBatch = vi.fn()
const resolveCustomerContacts = vi.fn()

vi.mock("@/lib/push/expo-push", async () => {
  const actual = await vi.importActual<typeof import("@/lib/push/expo-push")>("@/lib/push/expo-push")
  return { ...actual, sendExpoPushMessages: (...a: unknown[]) => sendExpoPushMessages(...a) }
})
vi.mock("@/lib/email/send-email", async () => {
  const actual = await vi.importActual<typeof import("@/lib/email/send-email")>("@/lib/email/send-email")
  return { ...actual, sendEmailBatch: (...a: unknown[]) => sendEmailBatch(...a) }
})
vi.mock("@/lib/push/customer-contacts", () => ({
  resolveCustomerContacts: (...a: unknown[]) => resolveCustomerContacts(...a),
}))

import { readUnsubscribeToken } from "@/lib/notifications/unsubscribe"

import { broadcastToOrgs, previewOrgBroadcast } from "./broadcast-orgs"

const databaseUrl = testDatabaseUrl()
const sender = { clerkUserId: "ops_1", email: "ops@admobihq.com" }

describe.skipIf(!databaseUrl)("broadcastToOrgs", { timeout: 60_000 }, () => {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
  const tag = `bco-${Date.now()}`
  let orgId = 0
  let emptyOrgId = 0
  const owner = `${tag}-owner`
  const plain = `${tag}-plain`

  const base = {
    org_ids: [] as number[],
    member_scope: "owners_admins" as const,
    channels: ["in_app", "push", "email"] as ("in_app" | "push" | "email")[],
    title: "We miss you, {{first_name}}",
    body: "{{org_name}} hasn't run a campaign in a while.",
    category: "announcement" as const,
    email_subject: "Hello {{first_name}}",
    email_body: "Hi {{first_name}},\n\nAbout {{org_name}}.\n\nThe Admobi team",
  }

  beforeAll(async () => {
    orgId = (await prisma.advertiserOrg.create({ data: { name: `${tag} Foods` } })).id
    emptyOrgId = (await prisma.advertiserOrg.create({ data: { name: `${tag} Empty` } })).id
    base.org_ids = [orgId]
    await prisma.advertiserMember.create({ data: { org_id: orgId, clerk_user_id: owner, is_owner: true } })
    await prisma.advertiserMember.create({ data: { org_id: orgId, clerk_user_id: plain } })
    await prisma.customerPushToken.createMany({
      data: [
        { expo_push_token: `${tag}-owner-tok`, clerk_user_id: owner },
        { expo_push_token: `${tag}-plain-tok`, clerk_user_id: plain },
        { expo_push_token: `${tag}-anon-tok`, clerk_user_id: null },
      ],
    })
  }, 60_000)

  afterAll(async () => {
    vi.unstubAllEnvs()
    await prisma.notificationPreference.deleteMany({ where: { clerk_user_id: { startsWith: tag } } })
    await prisma.accountRestriction.deleteMany({ where: { created_by_clerk_id: tag } })
    await prisma.announcementDelivery.deleteMany({ where: { clerk_user_id: { startsWith: tag } } })
    await prisma.pushTicket.deleteMany({ where: { expo_push_token: { startsWith: tag } } })
    await prisma.announcementBroadcast.deleteMany({ where: { sent_by_clerk_id: sender.clerkUserId, org_ids: { has: orgId } } })
    await prisma.customerPushToken.deleteMany({ where: { expo_push_token: { startsWith: tag } } })
    await prisma.advertiserMember.deleteMany({ where: { clerk_user_id: { startsWith: tag } } })
    await prisma.advertiserOrg.deleteMany({ where: { id: { in: [orgId, emptyOrgId] } } })
    await prisma.$disconnect()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv("UNSUBSCRIBE_SECRET", "test-secret")
    resolveCustomerContacts.mockResolvedValue(
      new Map([
        [owner, { firstName: "Amina", email: "amina@example.com" }],
        [plain, { firstName: "Juma", email: "juma@example.com" }],
      ]),
    )
    sendExpoPushMessages.mockImplementation(async (messages: { to: string }[]) => ({
      outcomes: messages.map((m, i) => ({ status: "queued", token: m.to, ticketId: `t${i}` })),
      invalidTokens: [],
    }))
    sendEmailBatch.mockImplementation(async (m: unknown[]) => ({ sent: m.length, failed: 0 }))
  })

  const deliveries = (broadcastId: number) =>
    prisma.announcementDelivery.findMany({ where: { broadcast_id: broadcastId }, orderBy: { id: "asc" } })

  it("owners_admins on all channels reaches only the owner, personalised, on every surface", async () => {
    const b = await broadcastToOrgs(base, sender)

    expect(b).toMatchObject({ audience: "orgs", target_apps: [], target_count: 1, member_scope: "owners_admins" })
    expect(b.email_sent_count).toBe(1)

    const rows = await deliveries(b.id)
    expect(rows.map((r) => `${r.app}:${r.clerk_user_id.replace(`${tag}-`, "")}`).sort()).toEqual([
      "customer-mobile:owner",
      "customer-web:owner",
    ])
    expect(rows[0]!.title).toBe("We miss you, Amina")
    expect(rows[0]!.body).toBe(`${tag} Foods hasn't run a campaign in a while.`)

    const pushed = sendExpoPushMessages.mock.calls[0]![0] as { to: string; title: string }[]
    expect(pushed.map((p) => p.to)).toEqual([`${tag}-owner-tok`])
    expect(pushed[0]!.title).toBe("We miss you, Amina")

    const emails = sendEmailBatch.mock.calls[0]![0] as { to: string; subject: string; html: string }[]
    expect(emails).toHaveLength(1)
    expect(emails[0]).toMatchObject({ to: "amina@example.com", subject: "Hello Amina" })
    expect(emails[0]!.html).toContain(`${tag} Foods`)
    expect(sendEmailBatch.mock.calls[0]![1]).toEqual({ replyTo: "support@admobihq.com" })
  })

  it("carries a picture to the inbox, the phone and the email, and never loads it", async () => {
    const picture = { image_url: "https://store.example.com/ops-pictures/gone.png", image_alt: "The Kenyan flag" }
    const load = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("The picture can't be loaded"))
    const b = await broadcastToOrgs({ ...base, ...picture }, sender)
    expect(load).not.toHaveBeenCalled()
    load.mockRestore()
    expect(b).toMatchObject({ ...picture, email_sent_count: 1 })
    for (const row of await deliveries(b.id)) expect(row).toMatchObject(picture)
    expect(sendExpoPushMessages.mock.calls[0]![0][0]).toMatchObject({ richContent: { image: picture.image_url } })
    expect(sendEmailBatch.mock.calls[0]![0][0].html).toMatch(/<img[^>]*alt="The Kenyan flag"[^>]*src="https:\/\/store\.example\.com\/ops-pictures\/gone\.png"/)

    vi.clearAllMocks()
    await broadcastToOrgs(base, sender)
    expect(sendExpoPushMessages.mock.calls[0]![0][0]).not.toHaveProperty("richContent")
  })

  it("everyone adds the plain member", async () => {
    const b = await broadcastToOrgs({ ...base, member_scope: "everyone", channels: ["in_app"] }, sender)
    expect(b.target_count).toBe(2)
    expect(await deliveries(b.id)).toHaveLength(4) // 2 people x (web + mobile)
  })

  it("in-app only sends no push and no email", async () => {
    const b = await broadcastToOrgs({ ...base, channels: ["in_app"] }, sender)
    expect(sendExpoPushMessages).not.toHaveBeenCalled()
    expect(sendEmailBatch).not.toHaveBeenCalled()
    expect((await deliveries(b.id)).map((r) => r.app).sort()).toEqual(["customer-mobile", "customer-web"])
  })

  it("push only still lands in the mobile inbox but not the web one", async () => {
    const b = await broadcastToOrgs({ ...base, channels: ["push"] }, sender)
    expect((await deliveries(b.id)).map((r) => r.app)).toEqual(["customer-mobile"])
    expect(sendExpoPushMessages).toHaveBeenCalledTimes(1)
  })

  it("never targets anonymous tokens", async () => {
    await broadcastToOrgs({ ...base, member_scope: "everyone", channels: ["push"] }, sender)
    const tokens = (sendExpoPushMessages.mock.calls[0]![0] as { to: string }[]).map((p) => p.to)
    expect(tokens).not.toContain(`${tag}-anon-tok`)
    expect(tokens.sort()).toEqual([`${tag}-owner-tok`, `${tag}-plain-tok`])
  })

  it("someone with no email or first name still gets the other channels, with clean text", async () => {
    resolveCustomerContacts.mockResolvedValue(new Map())
    const b = await broadcastToOrgs({ ...base, title: "Hi {{first_name}}, welcome", body: "Hi {{first_name}}" }, sender)
    const emails = sendEmailBatch.mock.calls[0]?.[0] ?? []
    expect(emails).toHaveLength(0)
    const rows = await deliveries(b.id)
    expect(rows).toHaveLength(2)
    expect(rows[0]!.title).toBe("Hi, welcome")
    expect(JSON.stringify(rows)).not.toContain("{{")
  })

  it("an org with nobody eligible sends nothing and does not fail", async () => {
    const b = await broadcastToOrgs({ ...base, org_ids: [emptyOrgId] }, sender)
    expect(b).toMatchObject({ target_count: 0, status: "sent" })
    expect(sendExpoPushMessages).not.toHaveBeenCalled()
    expect(sendEmailBatch).not.toHaveBeenCalled()
  })

  it("a failed email batch is counted, not thrown", async () => {
    sendEmailBatch.mockResolvedValue({ sent: 0, failed: 1 })
    const b = await broadcastToOrgs({ ...base, channels: ["email"] }, sender)
    expect(b).toMatchObject({ email_sent_count: 0, email_failed_count: 1, status: "failed" })
  })

  it("previews the people and organizations without sending", async () => {
    expect(await previewOrgBroadcast([orgId, emptyOrgId], "everyone")).toEqual({ people: 2, organizations: 1 })
    expect(sendExpoPushMessages).not.toHaveBeenCalled()
  })

  it("puts a working unsubscribe link in every email", async () => {
    await broadcastToOrgs({ ...base, channels: ["email"] }, sender)
    const [email] = sendEmailBatch.mock.calls[0]![0] as { html: string; headers: Record<string, string> }[]
    const token = /\/unsubscribe\/([\w.-]+)"/.exec(email!.html)![1]!
    expect(readUnsubscribeToken(token)).toEqual({ audience: "customer", clerkUserId: owner, type: "product_news" })
    expect(email!.headers["List-Unsubscribe"]).toContain(token)
  })

  it("holds the emails, and counts them as failed, when no link can be made", async () => {
    vi.stubEnv("UNSUBSCRIBE_SECRET", "")
    vi.spyOn(console, "error").mockImplementation(() => {})
    const b = await broadcastToOrgs({ ...base, channels: ["in_app", "email"] }, sender)
    expect(sendEmailBatch).not.toHaveBeenCalled()
    expect(b).toMatchObject({ target_count: 1, email_sent_count: 0, email_failed_count: 1, status: "sent" })
  })

  describe("choices and restrictions", () => {
    const everyone = { ...base, member_scope: "everyone" as const }
    const turnOff = (channel: string) =>
      prisma.notificationPreference.create({ data: { audience: "customer", clerk_user_id: plain, type: "product_news", channel, enabled: false } })
    afterEach(async () => {
      await prisma.notificationPreference.deleteMany({ where: { clerk_user_id: plain } })
      await prisma.accountRestriction.deleteMany({ where: { created_by_clerk_id: tag } })
    })

    it("someone who turned both off still gets the inbox note", async () => {
      await turnOff("push")
      await turnOff("email")
      const b = await broadcastToOrgs({ ...everyone, org_ids: [orgId] }, sender)
      expect(b).toMatchObject({ target_count: 2, email_sent_count: 1, invalid_count: 0 })
      expect((await deliveries(b.id)).filter((r) => r.clerk_user_id === plain)).toHaveLength(2)
      expect((sendExpoPushMessages.mock.calls[0]![0] as { to: string }[]).map((p) => p.to)).toEqual([`${tag}-owner-tok`])
      expect((sendEmailBatch.mock.calls[0]![0] as { to: string }[]).map((m) => m.to)).toEqual(["amina@example.com"])
    })

    it("an email-only send doesn't count someone it can't reach", async () => {
      await turnOff("email")
      const emailOnly = { ...everyone, org_ids: [orgId], channels: ["email"] as ["email"] }
      expect(await broadcastToOrgs(emailOnly, sender)).toMatchObject({ target_count: 1, email_sent_count: 1 })
      expect(await previewOrgBroadcast([orgId], "everyone", ["email"])).toEqual({ people: 1, organizations: 1 })
      expect(await previewOrgBroadcast([orgId], "everyone")).toEqual({ people: 2, organizations: 1 })
    })

    it("skips a banned person, and everyone in a suspended organization", async () => {
      const restrict = (subject_type: string, subject_id: string, kind: string) =>
        prisma.accountRestriction.create({ data: { subject_type, subject_id, kind, reason: "test", created_by_clerk_id: tag, created_by_email: sender.email } })
      await restrict("customer", plain, "ban")
      const b = await broadcastToOrgs({ ...everyone, org_ids: [orgId] }, sender)
      expect(b.target_count).toBe(1)
      expect((await deliveries(b.id)).every((r) => r.clerk_user_id === owner)).toBe(true)
      expect(await previewOrgBroadcast([orgId], "everyone")).toEqual({ people: 1, organizations: 1 })

      await restrict("org", String(orgId), "suspend")
      vi.clearAllMocks()
      expect(await broadcastToOrgs({ ...everyone, org_ids: [orgId] }, sender)).toMatchObject({ target_count: 0, status: "sent" })
      expect(sendExpoPushMessages).not.toHaveBeenCalled()
      expect(sendEmailBatch).not.toHaveBeenCalled()
    })
  })
})
