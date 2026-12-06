import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"
import { resolveOrgRecipients } from "./org-recipients"

const databaseUrl = testDatabaseUrl()

describe.skipIf(!databaseUrl)("resolveOrgRecipients", { timeout: 30_000 }, () => {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
  const tag = `orgrcpt-${Date.now()}`
  let orgA = 0
  let orgB = 0

  async function starterRole(name: string) {
    return (
      (await prisma.advertiserRole.findFirst({ where: { org_id: null, name } })) ??
      (await prisma.advertiserRole.create({ data: { name, permissions: [] } }))
    )
  }

  beforeAll(async () => {
    const [admin, member] = [await starterRole("Admin"), await starterRole("Member")]
    orgA = (await prisma.advertiserOrg.create({ data: { name: `${tag}-A` } })).id
    orgB = (await prisma.advertiserOrg.create({ data: { name: `${tag}-B` } })).id
    const m = (id: string, org_id: number, extra: object = {}) =>
      prisma.advertiserMember.create({ data: { org_id, clerk_user_id: `${tag}-${id}`, ...extra } })
    await m("owner", orgA, { is_owner: true })
    await m("admin", orgA, { role_id: admin.id })
    await m("plain", orgA, { role_id: member.id })
    await m("removed-admin", orgA, { role_id: admin.id, removed_at: new Date() })
    await m("b-plain", orgB, { role_id: member.id })
  }, 30_000)

  afterAll(async () => {
    await prisma.advertiserMember.deleteMany({ where: { clerk_user_id: { startsWith: tag } } })
    await prisma.advertiserOrg.deleteMany({ where: { id: { in: [orgA, orgB] } } })
    await prisma.$disconnect()
  })

  const ids = (rows: { clerkUserId: string }[]) => rows.map((r) => r.clerkUserId.replace(`${tag}-`, "")).sort()

  it("owners_admins returns the owner and Admin-role members, never removed or plain members", async () => {
    expect(ids(await resolveOrgRecipients([orgA, orgB], "owners_admins"))).toEqual(["admin", "owner"])
  })

  it("everyone returns every active member of every chosen org", async () => {
    expect(ids(await resolveOrgRecipients([orgA, orgB], "everyone"))).toEqual(["admin", "b-plain", "owner", "plain"])
  })

  it("carries the org id so messages can name the right organization", async () => {
    const rows = await resolveOrgRecipients([orgB], "everyone")
    expect(rows).toEqual([{ clerkUserId: `${tag}-b-plain`, orgId: orgB }])
  })

  it("an org with nobody eligible, or no orgs at all, yields nothing", async () => {
    expect(await resolveOrgRecipients([orgB], "owners_admins")).toEqual([])
    expect(await resolveOrgRecipients([], "everyone")).toEqual([])
  })
})
