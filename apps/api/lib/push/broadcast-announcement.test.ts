import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"

const push = vi.hoisted(() => vi.fn())
vi.mock("@/lib/push/expo-push", async () => ({
  ...(await vi.importActual<typeof import("@/lib/push/expo-push")>("@/lib/push/expo-push")),
  sendExpoPushMessages: push,
}))
vi.mock("@/lib/push/recipient-names", () => ({ resolveFirstNames: async () => new Map() }))

import { prisma } from "@/lib/prisma"

import { broadcastAnnouncement } from "./broadcast-announcement"

const tag = `ba${Date.now()}`
const sender = { clerkUserId: tag, email: "ops@admobihq.com" }
const input = { title: "New", body: "Something new", category: "announcement" as const, target_apps: ["customer-mobile", "driver-mobile", "customer-web", "driver-web"] as const }

describe.skipIf(!testDatabaseUrl())("broadcastAnnouncement", { timeout: 60_000 }, () => {
  const people = ["wants", "off", "banned"]
  const restrict = (subject_type: string, subject_id: string) =>
    prisma.accountRestriction.create({ data: { subject_type, subject_id, kind: "ban", reason: "test", created_by_clerk_id: tag, created_by_email: sender.email } })
  const send = () => broadcastAnnouncement({ ...input, target_apps: [...input.target_apps] }, sender)

  beforeAll(async () => {
    const tokens = [...people, "anon"].map((who) => ({ expo_push_token: `${tag}-${who}`, clerk_user_id: who === "anon" ? null : `${tag}-${who}` }))
    await prisma.customerPushToken.createMany({ data: tokens.map((t) => ({ ...t, expo_push_token: `${t.expo_push_token}-c` })) })
    await prisma.driverPushToken.createMany({ data: tokens.map((t) => ({ ...t, expo_push_token: `${t.expo_push_token}-d` })) })
    await prisma.driverProfile.createMany({ data: people.map((who) => ({ clerk_user_id: `${tag}-${who}` })) })
  })
  afterAll(async () => {
    const mine = { startsWith: tag }
    await prisma.announcementBroadcast.deleteMany({ where: { sent_by_clerk_id: tag } })
    await prisma.pushTicket.deleteMany({ where: { expo_push_token: mine } })
    await prisma.customerPushToken.deleteMany({ where: { expo_push_token: mine } })
    await prisma.driverPushToken.deleteMany({ where: { expo_push_token: mine } })
    await prisma.driverProfile.deleteMany({ where: { clerk_user_id: mine } })
    await prisma.notificationPreference.deleteMany({ where: { clerk_user_id: mine } })
    await prisma.accountRestriction.deleteMany({ where: { created_by_clerk_id: tag } })
  })
  beforeEach(() => {
    vi.clearAllMocks()
    push.mockImplementation(async (messages: { to: string }[]) => ({
      outcomes: messages.map((m) => ({ status: "queued", token: m.to, ticketId: `t-${m.to}` })),
      invalidTokens: [],
    }))
  })

  it("keeps the inbox note but not the alert for someone who turned news off, and skips a banned person", async () => {
    const everyone = await send()
    await prisma.notificationPreference.createMany({
      data: ["customer", "driver"].map((audience) => ({ audience, clerk_user_id: `${tag}-off`, type: "product_news", channel: "push", enabled: false })),
    })
    await restrict("customer", `${tag}-banned`)
    await restrict("driver", `${tag}-banned`)
    push.mockClear()

    const sent = await send()
    // The banned person's two phones and their driver web inbox.
    expect(everyone.target_count - sent.target_count).toBe(3)
    const pushed = push.mock.calls.flatMap(([messages]) => (messages as { to: string }[]).map((m) => m.to)).filter((to) => to.startsWith(tag))
    expect(pushed.sort()).toEqual([`${tag}-anon-c`, `${tag}-anon-d`, `${tag}-wants-c`, `${tag}-wants-d`])
    const rows = await prisma.announcementDelivery.findMany({ where: { broadcast_id: sent.id, clerk_user_id: { startsWith: tag } } })
    expect(rows.map((r) => `${r.app}:${r.clerk_user_id.slice(tag.length + 1)}`).sort()).toEqual([
      "customer-mobile:off",
      "customer-mobile:wants",
      "driver-mobile:off",
      "driver-mobile:wants",
      "driver-web:off",
      "driver-web:wants",
    ])
  })
})
