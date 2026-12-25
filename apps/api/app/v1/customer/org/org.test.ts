import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

import {
  generateAdvertiserInviteToken,
  hashAdvertiserInviteToken,
} from "@/lib/advertiser/advertiser-invite-token"
import { testDatabaseUrl } from "@/lib/test-database-url"

const databaseUrl = testDatabaseUrl()

let actingUserId = ""
let actingOrgId = 0
let actingIsOwner = true
let actingPermissions = new Set<string>(["team:manage", "org:manage"])

vi.mock("@/lib/api-utils", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api-utils")>("@/lib/api-utils")
  return {
    ...actual,
    requireCustomerAccess: vi.fn(async () => ({
      access: {
        userId: actingUserId,
        orgId: actingOrgId,
        isOwner: actingIsOwner,
        permissions: actingPermissions,
      },
    })),
    requireCustomerPermissionAccess: vi.fn(async (permission: string) => {
      if (!actingIsOwner && !actingPermissions.has(permission)) {
        return {
          error: new Response(JSON.stringify({ error: `Forbidden — "${permission}" access required` }), {
            status: 403,
          }),
        }
      }
      return {
        access: {
          userId: actingUserId,
          orgId: actingOrgId,
          isOwner: actingIsOwner,
          permissions: actingPermissions,
        },
      }
    }),
    requireCustomerIdentityAccess: vi.fn(async () => ({
      access: { userId: actingUserId },
    })),
  }
})

vi.mock("@/lib/email/send-email", () => ({
  sendEmail: vi.fn(async () => ({ success: true })),
}))
vi.mock("@/lib/email/render-template", () => ({
  renderTemplate: vi.fn(async () => "<html></html>"),
}))
vi.mock("@/lib/customer/customer-clerk", () => ({
  getCustomerEmail: vi.fn(async (id: string) => `${id}@example.com`),
  getCustomerName: vi.fn(async () => "Test User"),
  getCustomerCompanyName: vi.fn(async () => "Test Co"),
  customerClerkClient: {
    users: {
      // Mirrors the email convention above so findClerkUserIdByEmail resolves.
      getUserList: vi.fn(async (params: { emailAddress?: string[]; userId?: string[] }) => {
        const email = params.emailAddress?.[0]
        if (!email) return { data: [] }
        return { data: [{ id: email.replace(/@example\.com$/, "") }] }
      }),
    },
  },
}))
vi.mock("@/lib/audit", () => ({
  auditFromCustomerUser: vi.fn(async () => undefined),
}))

describe.skipIf(!databaseUrl)("customer org team routes", () => {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
  const stamp = Date.now()
  const ownerId = `org-test-owner-${stamp}`
  const inviteeId = `org-test-invitee-${stamp}`
  let orgId = 0
  let memberRoleId = 0
  let ownerMemberId = 0

  beforeAll(async () => {
    const role =
      (await prisma.advertiserRole.findFirst({ where: { org_id: null, name: "Member" } })) ??
      (await prisma.advertiserRole.create({
        data: { org_id: null, name: "Member", permissions: ["campaigns:read", "campaigns:write"] },
      }))
    memberRoleId = role.id

    const org = await prisma.advertiserOrg.create({ data: { name: "Org Test Co" } })
    orgId = org.id
    const owner = await prisma.advertiserMember.create({
      data: { org_id: org.id, clerk_user_id: ownerId, is_owner: true },
    })
    ownerMemberId = owner.id
    actingUserId = ownerId
    actingOrgId = orgId
    actingIsOwner = true
  }, 30_000)

  afterAll(async () => {
    await prisma.advertiserInvitation.deleteMany({ where: { org_id: orgId } })
    await prisma.advertiserOrg.deleteMany({ where: { id: orgId } })
    await prisma.advertiserMember.deleteMany({
      where: { clerk_user_id: { in: [ownerId, inviteeId] } },
    })
    await prisma.$disconnect()
  })

  it(
    "refuses to remove the last owner",
    async () => {
      const { DELETE } = await import("./members/[id]/route")
      const res = await DELETE(new Request("http://localhost", { method: "DELETE" }), {
        params: Promise.resolve({ id: String(ownerMemberId) }),
      })
      expect(res.status).toBe(409)
    },
    30_000,
  )

  it(
    "accept joins the inviting org without creating a solo org",
    async () => {
      const token = generateAdvertiserInviteToken()
      await prisma.advertiserInvitation.create({
        data: {
          org_id: orgId,
          email: `${inviteeId}@example.com`,
          role_id: memberRoleId,
          token_hash: hashAdvertiserInviteToken(token),
          expires_at: new Date(Date.now() + 86_400_000),
          invited_by_clerk_user_id: ownerId,
        },
      })

      actingUserId = inviteeId
      const { POST } = await import("./invitations/accept/[token]/route")
      const res = await POST(new Request("http://localhost", { method: "POST" }), {
        params: Promise.resolve({ token }),
      })
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.org).toMatchObject({
        id: orgId,
        name: "Org Test Co",
        memberCount: 2,
        myRoleName: "Member",
        isOwner: false,
      })
      // Clients gate UI on this, so it must reflect the invited role exactly.
      expect(body.org.permissions).toEqual(
        expect.arrayContaining(["campaigns:read", "campaigns:write"]),
      )
      expect(body.org.permissions).not.toContain("campaigns:submit")

      const member = await prisma.advertiserMember.findUnique({
        where: { clerk_user_id: inviteeId },
      })
      expect(member?.org_id).toBe(orgId)
      expect(member?.is_owner).toBe(false)

      // `every` would also match member-less orgs left behind by parallel
      // suites (vacuous truth), so ask for orgs this user is actually in.
      const soloOrgs = await prisma.advertiserOrg.count({
        where: { members: { some: { clerk_user_id: inviteeId } }, id: { not: orgId } },
      })
      expect(soloOrgs).toBe(0)

      actingUserId = ownerId
    },
    30_000,
  )

  it(
    "returns 403 when a non-owner without team:manage lists members",
    async () => {
      actingUserId = inviteeId
      actingOrgId = orgId
      actingIsOwner = false
      actingPermissions = new Set(["campaigns:read"])

      const { GET } = await import("./members/route")
      const res = await GET()
      expect(res.status).toBe(403)

      actingUserId = ownerId
      actingIsOwner = true
      actingPermissions = new Set(["team:manage", "org:manage"])
    },
    30_000,
  )

  it(
    "refuses to promote to admin unless the caller is an admin, and never self-promotes",
    async () => {
      const invitee = await prisma.advertiserMember.findUnique({
        where: { clerk_user_id: inviteeId },
      })
      expect(invitee).toBeTruthy()

      // A custom role can grant team:manage — without an is_owner guard this
      // is a path from "manage the team" to the full permission set.
      actingUserId = inviteeId
      actingIsOwner = false
      actingPermissions = new Set(["team:manage"])

      const { PATCH } = await import("./members/[id]/route")
      const selfPromote = await PATCH(
        new Request("http://localhost", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isOwner: true }),
        }),
        { params: Promise.resolve({ id: String(invitee!.id) }) },
      )
      expect(selfPromote.status).toBe(403)

      const unchanged = await prisma.advertiserMember.findUnique({
        where: { clerk_user_id: inviteeId },
      })
      expect(unchanged?.is_owner).toBe(false)

      // Role changes remain a team:manage concern.
      const roleChange = await PATCH(
        new Request("http://localhost", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ roleId: memberRoleId }),
        }),
        { params: Promise.resolve({ id: String(invitee!.id) }) },
      )
      expect(roleChange.status).toBe(200)

      actingUserId = ownerId
      actingIsOwner = true
      actingPermissions = new Set(["team:manage", "org:manage"])
    },
    30_000,
  )

  it(
    "refuses to invite an address that is already an active member",
    async () => {
      actingUserId = ownerId
      actingOrgId = orgId
      actingIsOwner = true
      actingPermissions = new Set(["team:manage", "org:manage"])

      const { POST } = await import("./members/route")
      const res = await POST(
        new Request("http://localhost", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: `${inviteeId}@example.com`, roleId: memberRoleId }),
        }),
      )
      expect(res.status).toBe(409)
    },
    30_000,
  )

  it(
    "blocks account deletion while the user is the sole owner",
    async () => {
      actingUserId = ownerId
      actingOrgId = orgId
      actingIsOwner = true

      const { GET } = await import("./deletion-status/route")
      const res = await GET()
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.isSoleOwner).toBe(true)
      expect(body.canDeleteAccount).toBe(false)
    },
    30_000,
  )

  it(
    "soft-deletes a member and hides them from the roster",
    async () => {
      const invitee = await prisma.advertiserMember.findUnique({
        where: { clerk_user_id: inviteeId },
      })
      expect(invitee).toBeTruthy()

      actingUserId = ownerId
      actingIsOwner = true
      actingPermissions = new Set(["team:manage", "org:manage"])

      const { DELETE } = await import("./members/[id]/route")
      const res = await DELETE(new Request("http://localhost", { method: "DELETE" }), {
        params: Promise.resolve({ id: String(invitee!.id) }),
      })
      expect(res.status).toBe(200)

      const removed = await prisma.advertiserMember.findUnique({
        where: { clerk_user_id: inviteeId },
      })
      expect(removed?.removed_at).not.toBeNull()

      const { GET } = await import("./members/route")
      const list = await GET()
      expect(list.status).toBe(200)
      const body = await list.json()
      expect(body.members.every((m: { clerkUserId: string }) => m.clerkUserId !== inviteeId)).toBe(
        true,
      )
    },
    30_000,
  )

  it(
    "transfers ownership and clears the sole-owner block",
    async () => {
      // Reactivate invitee so they can become owner.
      const invitee = await prisma.advertiserMember.update({
        where: { clerk_user_id: inviteeId },
        data: { removed_at: null, is_owner: false, role_id: memberRoleId },
      })

      actingUserId = ownerId
      actingOrgId = orgId
      actingIsOwner = true
      actingPermissions = new Set(["team:manage", "org:manage"])

      const { POST } = await import("./transfer-ownership/route")
      const res = await POST(
        new Request("http://localhost", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ memberId: invitee.id }),
        }),
      )
      expect(res.status).toBe(200)

      const [former, next] = await Promise.all([
        prisma.advertiserMember.findUnique({ where: { clerk_user_id: ownerId } }),
        prisma.advertiserMember.findUnique({ where: { clerk_user_id: inviteeId } }),
      ])
      expect(former?.is_owner).toBe(false)
      expect(next?.is_owner).toBe(true)

      const { GET } = await import("./deletion-status/route")
      const status = await GET()
      const body = await status.json()
      expect(body.isSoleOwner).toBe(false)
      expect(body.canDeleteAccount).toBe(true)
    },
    30_000,
  )
})

describe.skipIf(!databaseUrl)("leave organization and accept-invitation conflicts", () => {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
  const stamp = Date.now()
  const orgIds: number[] = []
  const userIds: string[] = []

  afterAll(async () => {
    await prisma.advertiserInvitation.deleteMany({ where: { org_id: { in: orgIds } } })
    await prisma.advertiserMember.deleteMany({ where: { clerk_user_id: { in: userIds } } })
    await prisma.advertiserOrg.deleteMany({ where: { id: { in: orgIds } } })
    await prisma.$disconnect()
  })

  it(
    "a non-owner can leave; the sole owner is refused until they transfer",
    async () => {
      const ownerId = `leave-test-owner-${stamp}`
      const memberId = `leave-test-member-${stamp}`
      userIds.push(ownerId, memberId)

      const org = await prisma.advertiserOrg.create({ data: { name: "Leave Test Org" } })
      orgIds.push(org.id)
      await prisma.advertiserMember.create({
        data: { org_id: org.id, clerk_user_id: ownerId, is_owner: true },
      })
      const memberRole =
        (await prisma.advertiserRole.findFirst({ where: { org_id: null, name: "Member" } })) ??
        (await prisma.advertiserRole.create({
          data: { org_id: null, name: "Member", permissions: ["campaigns:read"] },
        }))
      await prisma.advertiserMember.create({
        data: { org_id: org.id, clerk_user_id: memberId, role_id: memberRole.id, is_owner: false },
      })

      actingUserId = memberId
      actingOrgId = org.id
      actingIsOwner = false

      const { POST: leaveAsMember } = await import("./leave/route")
      const memberRes = await leaveAsMember()
      expect(memberRes.status).toBe(200)
      const leftMember = await prisma.advertiserMember.findUnique({
        where: { clerk_user_id: memberId },
      })
      expect(leftMember?.removed_at).not.toBeNull()

      actingUserId = ownerId
      actingIsOwner = true

      const { POST: leaveAsOwner } = await import("./leave/route")
      const ownerRes = await leaveAsOwner()
      expect(ownerRes.status).toBe(409)
      const stillOwner = await prisma.advertiserMember.findUnique({
        where: { clerk_user_id: ownerId },
      })
      expect(stillOwner?.removed_at).toBeNull()
    },
    30_000,
  )

  it(
    "accept: an empty solo org still requires consent, and says it is empty",
    async () => {
      const aliceId = `accept-solo-alice-${stamp}`
      const inviterId = `accept-solo-inviter-${stamp}`
      userIds.push(aliceId, inviterId)

      const soloOrg = await prisma.advertiserOrg.create({ data: { name: "Alice's Organization" } })
      const invitingOrg = await prisma.advertiserOrg.create({ data: { name: "Invited Co" } })
      orgIds.push(soloOrg.id, invitingOrg.id)
      await prisma.advertiserMember.create({
        data: { org_id: soloOrg.id, clerk_user_id: aliceId, is_owner: true },
      })
      await prisma.advertiserMember.create({
        data: { org_id: invitingOrg.id, clerk_user_id: inviterId, is_owner: true },
      })

      const token = generateAdvertiserInviteToken()
      await prisma.advertiserInvitation.create({
        data: {
          org_id: invitingOrg.id,
          email: `${aliceId}@example.com`,
          role_id: null,
          token_hash: hashAdvertiserInviteToken(token),
          expires_at: new Date(Date.now() + 86_400_000),
          invited_by_clerk_user_id: inviterId,
        },
      })

      actingUserId = aliceId
      const { POST } = await import("./invitations/accept/[token]/route")

      // Even an untouched workspace is the caller's to keep — accepting must
      // never delete it off the back of a link visit.
      const conflictRes = await POST(new Request("http://localhost", { method: "POST" }), {
        params: Promise.resolve({ token }),
      })
      expect(conflictRes.status).toBe(409)
      const conflictBody = await conflictRes.json()
      expect(conflictBody.reason).toBe("solo_org_conflict")
      expect(conflictBody.soloOrgIsEmpty).toBe(true)
      expect(conflictBody.campaignCount).toBe(0)

      const stillThere = await prisma.advertiserOrg.findUnique({ where: { id: soloOrg.id } })
      expect(stillThere).not.toBeNull()

      const res = await POST(
        new Request("http://localhost", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ leaveSoleOrg: true }),
        }),
        { params: Promise.resolve({ token }) },
      )
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.orgId).toBe(invitingOrg.id)

      const deletedSoloOrg = await prisma.advertiserOrg.findUnique({ where: { id: soloOrg.id } })
      expect(deletedSoloOrg).toBeNull()
      orgIds.splice(orgIds.indexOf(soloOrg.id), 1)

      const aliceMembership = await prisma.advertiserMember.findUnique({
        where: { clerk_user_id: aliceId },
      })
      expect(aliceMembership?.org_id).toBe(invitingOrg.id)
    },
    30_000,
  )

  it(
    "accept: a solo org with campaigns asks first, and names what would be detached",
    async () => {
      const carolId = `accept-solo-carol-${stamp}`
      const inviterId = `accept-carol-inviter-${stamp}`
      userIds.push(carolId, inviterId)

      const soloOrg = await prisma.advertiserOrg.create({ data: { name: "Carol's Organization" } })
      const invitingOrg = await prisma.advertiserOrg.create({ data: { name: "Carol Invited Co" } })
      orgIds.push(soloOrg.id, invitingOrg.id)
      await prisma.advertiserMember.create({
        data: { org_id: soloOrg.id, clerk_user_id: carolId, is_owner: true },
      })
      await prisma.advertiserMember.create({
        data: { org_id: invitingOrg.id, clerk_user_id: inviterId, is_owner: true },
      })
      const campaign = await prisma.campaign.create({
        data: {
          org_id: soloOrg.id,
          clerk_user_id: carolId,
          name: "Carol draft",
          format: "taxi_top",
          status: "draft",
        },
      })

      const token = generateAdvertiserInviteToken()
      await prisma.advertiserInvitation.create({
        data: {
          org_id: invitingOrg.id,
          email: `${carolId}@example.com`,
          role_id: null,
          token_hash: hashAdvertiserInviteToken(token),
          expires_at: new Date(Date.now() + 86_400_000),
          invited_by_clerk_user_id: inviterId,
        },
      })

      actingUserId = carolId
      const { POST } = await import("./invitations/accept/[token]/route")

      const conflictRes = await POST(new Request("http://localhost", { method: "POST" }), {
        params: Promise.resolve({ token }),
      })
      expect(conflictRes.status).toBe(409)
      const conflictBody = await conflictRes.json()
      expect(conflictBody.reason).toBe("solo_org_conflict")
      expect(conflictBody.currentOrgName).toBe("Carol's Organization")
      // The confirm copy depends on this — a silent detach is data loss.
      expect(conflictBody.campaignCount).toBe(1)

      const resolvedRes = await POST(
        new Request("http://localhost", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ leaveSoleOrg: true }),
        }),
        { params: Promise.resolve({ token }) },
      )
      expect(resolvedRes.status).toBe(200)

      // The old org is retired, not removed: the campaign keeps it, so ops
      // still sees "Carol's Organization (former advertiser)".
      const kept = await prisma.campaign.findUnique({ where: { id: campaign.id } })
      expect(kept?.org_id).toBe(soloOrg.id)
      const retired = await prisma.advertiserOrg.findUnique({ where: { id: soloOrg.id } })
      expect(retired?.deleted_at).not.toBeNull()
      expect(await prisma.advertiserMember.count({ where: { org_id: soloOrg.id } })).toBe(0)
      await prisma.campaign.delete({ where: { id: campaign.id } })
    },
    30_000,
  )

  it(
    "decline: records the refusal and leaves the caller's own org untouched",
    async () => {
      const frankId = `decline-frank-${stamp}`
      const inviterId = `decline-inviter-${stamp}`
      userIds.push(frankId, inviterId)

      const franksOrg = await prisma.advertiserOrg.create({ data: { name: "Frank's Organization" } })
      const invitingOrg = await prisma.advertiserOrg.create({ data: { name: "Decline Co" } })
      orgIds.push(franksOrg.id, invitingOrg.id)
      await prisma.advertiserMember.create({
        data: { org_id: franksOrg.id, clerk_user_id: frankId, is_owner: true },
      })
      await prisma.advertiserMember.create({
        data: { org_id: invitingOrg.id, clerk_user_id: inviterId, is_owner: true },
      })

      const token = generateAdvertiserInviteToken()
      const invitation = await prisma.advertiserInvitation.create({
        data: {
          org_id: invitingOrg.id,
          email: `${frankId}@example.com`,
          role_id: null,
          token_hash: hashAdvertiserInviteToken(token),
          expires_at: new Date(Date.now() + 86_400_000),
          invited_by_clerk_user_id: inviterId,
        },
      })

      actingUserId = frankId
      const { POST } = await import("./invitations/decline/[token]/route")
      const res = await POST(new Request("http://localhost", { method: "POST" }), {
        params: Promise.resolve({ token }),
      })
      expect(res.status).toBe(200)

      const declinedRow = await prisma.advertiserInvitation.findUnique({
        where: { id: invitation.id },
      })
      expect(declinedRow?.declined_at).not.toBeNull()
      expect(declinedRow?.accepted_at).toBeNull()

      // The whole point: saying no costs the invitee nothing.
      const stillOwner = await prisma.advertiserMember.findUnique({
        where: { clerk_user_id: frankId },
      })
      expect(stillOwner?.org_id).toBe(franksOrg.id)
      const ownOrg = await prisma.advertiserOrg.findUnique({ where: { id: franksOrg.id } })
      expect(ownOrg).not.toBeNull()

      // A declined invitation can't then be accepted.
      const { POST: acceptPost } = await import("./invitations/accept/[token]/route")
      const acceptRes = await acceptPost(new Request("http://localhost", { method: "POST" }), {
        params: Promise.resolve({ token }),
      })
      expect(acceptRes.status).toBe(409)
    },
    30_000,
  )
  it(
    "someone who left can be invited back, and someone who left another org can join this one",
    async () => {
      const helenId = `reinvite-helen-${stamp}`
      const bossId = `reinvite-boss-${stamp}`
      userIds.push(helenId, bossId)
      const oldOrg = await prisma.advertiserOrg.create({ data: { name: "Old Co" } })
      const newOrg = await prisma.advertiserOrg.create({ data: { name: "New Co" } })
      orgIds.push(oldOrg.id, newOrg.id)
      const boss = await prisma.advertiserMember.create({ data: { org_id: newOrg.id, clerk_user_id: bossId, is_owner: true } })
      await prisma.advertiserMember.create({
        data: { org_id: oldOrg.id, clerk_user_id: helenId, is_owner: false, removed_at: new Date() },
      })
      const role = await prisma.advertiserRole.findFirstOrThrow({ where: { org_id: null, name: "Member" } })
      const token = generateAdvertiserInviteToken()
      const invite = await prisma.advertiserInvitation.create({
        data: {
          org_id: newOrg.id, email: `${helenId}@example.com`, role_id: role.id, token_hash: hashAdvertiserInviteToken(token),
          expires_at: new Date(Date.now() + 86_400_000), invited_by_clerk_user_id: bossId,
        },
      })
      actingUserId = helenId
      const { POST: accept } = await import("./invitations/accept/[token]/route")
      const joined = await accept(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ token }) })
      expect(joined.status).toBe(200)
      const row = await prisma.advertiserMember.findUniqueOrThrow({ where: { clerk_user_id: helenId } })
      expect(row).toMatchObject({ org_id: newOrg.id, removed_at: null, is_owner: false })

      // A team manager who isn't an owner can't remove one, even when another owner remains.
      await prisma.advertiserMember.update({ where: { id: row.id }, data: { is_owner: true } })
      actingOrgId = newOrg.id
      actingIsOwner = false
      const { DELETE } = await import("./members/[id]/route")
      const remove = () => DELETE(new Request("http://localhost", { method: "DELETE" }), { params: Promise.resolve({ id: String(boss.id) }) })
      expect((await remove()).status).toBe(403)
      actingIsOwner = true

      // Gone again: the accepted invitation no longer blocks a new one.
      await prisma.advertiserMember.update({ where: { id: row.id }, data: { removed_at: new Date(), is_owner: false } })
      actingUserId = bossId
      const { POST: inviteAgain } = await import("./members/route")
      const res = await inviteAgain(
        new Request("http://localhost", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: `${helenId}@example.com`, roleId: role.id }),
        }),
      )
      expect(res.status).toBeLessThan(300)
      expect(await prisma.advertiserInvitation.findUniqueOrThrow({ where: { id: invite.id } })).toMatchObject({ accepted_at: null })
    },
    60_000,
  )

  it(
    "an owner alone in an empty workspace can delete their account, whatever it is called",
    async () => {
      const ivyId = `delete-ivy-${stamp}`
      userIds.push(ivyId)
      const org = await prisma.advertiserOrg.create({ data: { name: "Ivy Trading Ltd" } })
      orgIds.push(org.id)
      await prisma.advertiserMember.create({ data: { org_id: org.id, clerk_user_id: ivyId, is_owner: true } })
      actingUserId = ivyId
      actingOrgId = org.id
      actingIsOwner = true
      const { GET } = await import("./deletion-status/route")
      const status = async () => (await GET()).json()
      expect(await status()).toMatchObject({ canDeleteAccount: true, isSoleOwner: true })
      await prisma.walletTransaction.create({
        data: { org_id: org.id, kind: "top_up", amount_kes: 100, provider: "manual", description: "ivy", occurred_at: new Date() },
      })
      expect(await status()).toMatchObject({ canDeleteAccount: false })
      await prisma.walletTransaction.deleteMany({ where: { org_id: org.id } })
    },
    30_000,
  )


  it(
    "accept: refuses when the signed-in email does not match the invitation",
    async () => {
      const daveId = `accept-mismatch-dave-${stamp}`
      const inviterId = `accept-mismatch-inviter-${stamp}`
      userIds.push(daveId, inviterId)

      const invitingOrg = await prisma.advertiserOrg.create({ data: { name: "Mismatch Co" } })
      orgIds.push(invitingOrg.id)
      await prisma.advertiserMember.create({
        data: { org_id: invitingOrg.id, clerk_user_id: inviterId, is_owner: true },
      })

      const token = generateAdvertiserInviteToken()
      await prisma.advertiserInvitation.create({
        data: {
          org_id: invitingOrg.id,
          email: "someone-else@example.com",
          role_id: null,
          token_hash: hashAdvertiserInviteToken(token),
          expires_at: new Date(Date.now() + 86_400_000),
          invited_by_clerk_user_id: inviterId,
        },
      })

      actingUserId = daveId
      const { POST } = await import("./invitations/accept/[token]/route")
      const res = await POST(new Request("http://localhost", { method: "POST" }), {
        params: Promise.resolve({ token }),
      })
      expect(res.status).toBe(403)

      const membership = await prisma.advertiserMember.findUnique({
        where: { clerk_user_id: daveId },
      })
      expect(membership).toBeNull()
    },
    30_000,
  )

  it(
    "accept: refuses an expired invitation",
    async () => {
      const eveId = `accept-expired-eve-${stamp}`
      const inviterId = `accept-expired-inviter-${stamp}`
      userIds.push(eveId, inviterId)

      const invitingOrg = await prisma.advertiserOrg.create({ data: { name: "Expired Co" } })
      orgIds.push(invitingOrg.id)
      await prisma.advertiserMember.create({
        data: { org_id: invitingOrg.id, clerk_user_id: inviterId, is_owner: true },
      })

      const token = generateAdvertiserInviteToken()
      await prisma.advertiserInvitation.create({
        data: {
          org_id: invitingOrg.id,
          email: `${eveId}@example.com`,
          role_id: null,
          token_hash: hashAdvertiserInviteToken(token),
          expires_at: new Date(Date.now() - 1_000),
          invited_by_clerk_user_id: inviterId,
        },
      })

      actingUserId = eveId
      const { POST } = await import("./invitations/accept/[token]/route")
      const res = await POST(new Request("http://localhost", { method: "POST" }), {
        params: Promise.resolve({ token }),
      })
      expect(res.status).toBe(410)
    },
    30_000,
  )

  it(
    "accept: a real org with teammates returns tailored guidance, not an auto-resolve",
    async () => {
      const bobId = `accept-real-bob-${stamp}`
      const bobOwnerId = `accept-real-owner-${stamp}`
      const inviterId = `accept-real-inviter-${stamp}`
      userIds.push(bobId, bobOwnerId, inviterId)

      const bobsOrg = await prisma.advertiserOrg.create({ data: { name: "Bob's Team" } })
      const invitingOrg = await prisma.advertiserOrg.create({ data: { name: "Another Co" } })
      orgIds.push(bobsOrg.id, invitingOrg.id)
      await prisma.advertiserMember.create({
        data: { org_id: bobsOrg.id, clerk_user_id: bobOwnerId, is_owner: true },
      })
      const memberRole =
        (await prisma.advertiserRole.findFirst({ where: { org_id: null, name: "Member" } })) ??
        (await prisma.advertiserRole.create({
          data: { org_id: null, name: "Member", permissions: ["campaigns:read"] },
        }))
      await prisma.advertiserMember.create({
        data: { org_id: bobsOrg.id, clerk_user_id: bobId, role_id: memberRole.id, is_owner: false },
      })
      await prisma.advertiserMember.create({
        data: { org_id: invitingOrg.id, clerk_user_id: inviterId, is_owner: true },
      })

      const token = generateAdvertiserInviteToken()
      await prisma.advertiserInvitation.create({
        data: {
          org_id: invitingOrg.id,
          email: `${bobId}@example.com`,
          role_id: null,
          token_hash: hashAdvertiserInviteToken(token),
          expires_at: new Date(Date.now() + 86_400_000),
          invited_by_clerk_user_id: inviterId,
        },
      })

      actingUserId = bobId
      const { POST } = await import("./invitations/accept/[token]/route")
      const res = await POST(new Request("http://localhost", { method: "POST" }), {
        params: Promise.resolve({ token }),
      })
      expect(res.status).toBe(409)
      const body = await res.json()
      expect(body.reason).toBeUndefined()
      expect(body.error).toContain("Bob's Team")
      expect(body.error).toContain("leave it from Settings")
    },
    30_000,
  )
})
