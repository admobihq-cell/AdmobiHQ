import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"

const push = vi.hoisted(() => vi.fn())
vi.mock("@/lib/push/expo-push", async () => ({
  ...(await vi.importActual<typeof import("@/lib/push/expo-push")>("@/lib/push/expo-push")),
  sendExpoPushMessages: push,
}))
vi.mock("@/lib/push/recipient-names", () => ({ resolveFirstNames: async () => new Map() }))

import { prisma } from "@/lib/prisma"

import { listAnnouncementDeliveriesPage } from "./announcement-inbox"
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

  it("carries a picture with its description, and never loads it", async () => {
    const picture = { image_url: "https://store.example.com/ops-pictures/gone.png", image_alt: "The Kenyan flag" }
    const load = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("The picture can't be loaded"))
    const sent = await broadcastAnnouncement({ ...input, target_apps: [...input.target_apps], ...picture }, sender)
    expect(load).not.toHaveBeenCalled()
    load.mockRestore()
    expect(sent).toMatchObject(picture)
    const rows = await prisma.announcementDelivery.findMany({ where: { broadcast_id: sent.id } })
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) expect(row).toMatchObject(picture)
    expect(push.mock.calls[0]![0][0]).toMatchObject({ richContent: { image: picture.image_url } })

    // Taking the picture out of the library changes nothing for a message that has gone.
    const asset = await prisma.opsMediaAsset.create({ data: { name: tag, alt: picture.image_alt, url: picture.image_url, content_type: "image/png", size_bytes: 1, width: 1, height: 1, created_by_email: tag, archived_at: new Date() } })
    const reader = rows.find((row) => row.app === "driver-web")!
    expect((await listAnnouncementDeliveriesPage("driver-web", reader.clerk_user_id)).items[0]).toMatchObject(picture)
    await prisma.opsMediaAsset.delete({ where: { id: asset.id } })
  })
})
