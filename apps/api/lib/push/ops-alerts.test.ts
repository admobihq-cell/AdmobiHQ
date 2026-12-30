import { beforeEach, describe, expect, it, vi } from "vitest"

const findMany = vi.fn()
const sendExpoPushMessages = vi.fn()

vi.mock("@/lib/prisma", () => ({
  prisma: {
    opsPushToken: { findMany: (...a: unknown[]) => findMany(...a), deleteMany: vi.fn() },
    opsRoleAssignment: { findMany: vi.fn(async () => [{ clerk_user_id: "money", role: { permissions: ["finances"] } }]) },
    opsAlertPreference: { findMany: () => preferences() },
    opsRole: { findUnique: vi.fn(async () => ({ permissions: ["support"] })) },
  },
}))
const memberships = vi.fn()
const preferences = vi.fn()
vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: async () => ({ organizations: { getOrganizationMembershipList: () => memberships() } }),
}))
vi.mock("@/lib/push/expo-push", () => ({
  sendExpoPushMessages: (...a: unknown[]) => sendExpoPushMessages(...a),
}))
vi.mock("@/lib/push/receipts", () => ({ recordPushTickets: vi.fn() }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, "log").mockImplementation(() => {})
  preferences.mockResolvedValue([])
  findMany.mockResolvedValue([{ id: 1, expo_push_token: "ExponentPushToken[x]" }])
  sendExpoPushMessages.mockResolvedValue({ outcomes: [], invalidTokens: [] })
})

const hrefOfFirstMessage = () => sendExpoPushMessages.mock.calls[0]![0][0].data.href

describe("who gets an ops alert", () => {
  const sentTo = () => sendExpoPushMessages.mock.calls[0]![0].map((m: { to: string }) => m.to).sort()
  beforeEach(() => {
    vi.stubEnv("CLERK_ORG_ID", "org_1")
    findMany.mockResolvedValue(["admin", "money", "helper", "gone"].map((id, i) => ({ id: i, expo_push_token: id, clerk_user_id: id })))
    memberships.mockResolvedValue({
      data: [["admin", "org:admin"], ["money", "org:member"], ["helper", "org:member"]].map(([userId, role]) => ({ publicUserData: { userId, identifier: `${userId}@admobihq.com` }, role })),
    })
    return () => vi.unstubAllEnvs()
  })
  const alert = async (type: "finance" | "safety") =>
    (await import("./ops-alerts")).notifyOpsStaffAlert({ type, entityId: 1, submitterName: "x" })

  it("finance alerts reach admins and roles with finances only", async () => {
    await alert("finance")
    expect(sentTo()).toEqual(["admin", "money"])
  })

  it("skips phones that turned it off, but not for an SOS, and not if choices can't be read", async () => {
    preferences.mockResolvedValue([{ clerk_user_id: "admin", enabled: false }])
    await alert("finance")
    expect(sentTo()).toEqual(["money"])
    sendExpoPushMessages.mockClear()
    await alert("safety")
    expect(sentTo()).toHaveLength(4)
    sendExpoPushMessages.mockClear()
    vi.spyOn(console, "error").mockImplementation(() => {})
    preferences.mockRejectedValue(new Error("no table"))
    await alert("finance")
    expect(sentTo()).toEqual(["admin", "money"])
  })

  it("emails admins by default, members who asked, and nobody when staff can't be read", async () => {
    const { staffEmailsFor } = await import("../ops-staff")
    expect(await staffEmailsFor("finance")).toEqual(["admin@admobihq.com"])
    preferences.mockResolvedValue([{ clerk_user_id: "admin", enabled: false }, { clerk_user_id: "money", enabled: true }, { clerk_user_id: "helper", enabled: true }])
    expect(await staffEmailsFor("finance")).toEqual(["money@admobihq.com"])
    vi.spyOn(console, "error").mockImplementation(() => {})
    memberships.mockRejectedValue(new Error("clerk down"))
    expect(await staffEmailsFor("finance")).toEqual([])
  })

  it("an SOS, or a role lookup that fails, reaches everyone", async () => {
    await alert("safety")
    expect(sentTo()).toHaveLength(4)
    sendExpoPushMessages.mockClear()
    vi.spyOn(console, "error").mockImplementation(() => {})
    memberships.mockRejectedValue(new Error("clerk down"))
    await alert("finance")
    expect(sentTo()).toHaveLength(4)
  })
})

describe("notifyOpsStaffAlert href", () => {
  it("uses an href override verbatim", async () => {
    const { notifyOpsStaffAlert } = await import("./ops-alerts")
    await notifyOpsStaffAlert({ type: "finance", entityId: 0, submitterName: "Finance", href: "/(ops)/finances" })
    expect(hrefOfFirstMessage()).toBe("/(ops)/finances")
  })

  it("keeps the segment/id path without an override", async () => {
    const { notifyOpsStaffAlert } = await import("./ops-alerts")
    await notifyOpsStaffAlert({ type: "support", entityId: 12, submitterName: "Jane" })
    expect(hrefOfFirstMessage()).toBe("/(ops)/support/12")
  })
})
