import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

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
})
