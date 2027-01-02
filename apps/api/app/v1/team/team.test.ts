import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"

vi.mock("@/lib/api-utils", async () => ({
  ...(await vi.importActual<typeof import("@/lib/api-utils")>("@/lib/api-utils")),
  requireOpsAdminAccess: vi.fn(async () => ({ access: { userId: "ops_admin", email: "admin@admobihq.com" } })),
}))
vi.mock("@/lib/audit", () => ({ auditFromOpsUser: vi.fn(async () => undefined) }))
vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: async () => ({
    organizations: {
      getOrganizationMembershipList: async () => ({ data: [] }),
      deleteOrganizationMembership: async () => ({ publicUserData: null }),
    },
  }),
}))

import { prisma } from "@/lib/prisma"

import { DELETE } from "./[userId]/route"

describe.skipIf(!testDatabaseUrl())("removing someone from the ops team", { timeout: 30_000 }, () => {
  const tag = `team-${Date.now()}`
  const [gone, stays] = [`${tag}-gone`, `${tag}-stays`]
  const mine = { clerk_user_id: { startsWith: tag } }
  const view = (clerk_user_id: string, audience: string) => ({ clerk_user_id, audience, page: "campaigns", name: tag, query: { search: "Java House" } })

  beforeEach(() => void vi.stubEnv("CLERK_ORG_ID", "org_test"))
  afterAll(async () => {
    vi.unstubAllEnvs()
    await prisma.savedView.deleteMany({ where: mine })
    await prisma.opsAlertPreference.deleteMany({ where: mine })
    await prisma.$disconnect()
  })

  it("deletes their saved views and alert settings, and nobody else's", async () => {
    // The advertiser and ops sign-ins are separate, so an advertiser's view under the same id isn't theirs.
    await prisma.savedView.createMany({ data: [view(gone, "ops"), view(stays, "ops"), view(gone, "customer")] })
    await prisma.opsAlertPreference.createMany({ data: [gone, stays].map((clerk_user_id) => ({ clerk_user_id, type: "sos", channel: "push", enabled: false })) })
    expect((await DELETE(new Request("http://localhost", { method: "DELETE" }), { params: Promise.resolve({ userId: gone }) })).status).toBe(200)
    const views = await prisma.savedView.findMany({ where: mine, orderBy: { id: "asc" }, select: { clerk_user_id: true, audience: true } })
    expect(views).toEqual([{ clerk_user_id: stays, audience: "ops" }, { clerk_user_id: gone, audience: "customer" }])
    expect(await prisma.opsAlertPreference.findMany({ where: mine, select: { clerk_user_id: true } })).toEqual([{ clerk_user_id: stays }])
  })
})
