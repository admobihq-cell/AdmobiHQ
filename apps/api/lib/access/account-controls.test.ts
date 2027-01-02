import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { AUDIT_ENTITY_TYPES, nairobiDay, orgConfirmName, type AccountPersonDto, type OpsAdvertiserOrgDetailDto } from "@workspace/ops-contracts"

import { testDatabaseUrl } from "@/lib/test-database-url"

const mocks = vi.hoisted(() => {
  type Person = { id: string; email: string; fullName: string; phone?: string }
  /** One Clerk application: the advertiser and driver ones never share people. */
  const clerk = () => {
    const people = new Map<string, Person>()
    const sessions = new Map<string, string[]>()
    const state = { down: false, sessionsDown: false, revokeFails: false }
    const user = (p: Person) => ({
      id: p.id, fullName: p.fullName, firstName: p.fullName.split(" ")[0], username: null, createdAt: Date.UTC(2026, 0, 1), banned: false, locked: false, hasImage: false,
      primaryEmailAddressId: "e", emailAddresses: [{ id: "e", emailAddress: p.email }], primaryEmailAddress: { emailAddress: p.email },
      primaryPhoneNumber: p.phone ? { phoneNumber: p.phone } : null,
    })
    return {
      people, sessions, state,
      client: {
        users: {
          getUser: async (id: string) => {
            if (state.down) throw Object.assign(new Error("down"), { status: 503 })
            const p = people.get(id)
            if (!p) throw Object.assign(new Error("gone"), { status: 404 })
            return user(p)
          },
          getUserList: async ({ userId, emailAddress }: { userId?: string[]; emailAddress?: string[] }) => {
            if (state.down) throw new Error("down")
            const data = [...people.values()].filter((p) => (!userId || userId.includes(p.id)) && (!emailAddress || emailAddress.includes(p.email))).map(user)
            return { data, totalCount: data.length }
          },
        },
        sessions: {
          getSessionList: async ({ userId }: { userId: string }) => {
            if (state.sessionsDown) throw new Error("down")
            return { data: (sessions.get(userId) ?? []).map((id) => ({ id })) }
          },
          revokeSession: async (id: string) => {
            if (state.revokeFails) throw new Error("no")
            for (const [userId, ids] of sessions) sessions.set(userId, ids.filter((s) => s !== id))
          },
        },
      },
    }
  }
  return { customer: clerk(), driver: clerk(), ops: { userId: "ops_admin", email: "admin@admobihq.com", role: "admin", permissions: [] as string[] }, sendEmail: vi.fn(), sendNotices: vi.fn() }
})

vi.mock("@/lib/customer/customer-clerk", () => ({
  customerClerkClient: mocks.customer.client,
  getCustomerEmail: async (id: string) => mocks.customer.people.get(id)?.email ?? null,
  getCustomerName: async (id: string) => mocks.customer.people.get(id)?.fullName ?? null,
}))
vi.mock("@/lib/driver/driver-clerk", () => ({ driverClerkClient: mocks.driver.client, getDriverEmail: async (id: string) => mocks.driver.people.get(id)?.email ?? null }))
vi.mock("@/lib/auth", () => {
  const need = (ok: boolean) => {
    if (!ok) throw new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 })
    return mocks.ops
  }
  return {
    requireOpsUser: async () => need(true),
    requireOpsAdmin: async () => need(mocks.ops.role === "admin"),
    requireOpsPermission: async (p: string) => need(mocks.ops.role === "admin" || mocks.ops.permissions.includes(p)),
  }
})
vi.mock("@/lib/email/send-email", () => ({ sendEmail: mocks.sendEmail }))
vi.mock("@/lib/notifications/send-once", () => ({ sendNotices: mocks.sendNotices }))

import { GET as orgRoute } from "@/app/v1/advertiser-orgs/[id]/route"
import { POST as resendRoute } from "@/app/v1/advertiser-orgs/[id]/invitations/[invitationId]/resend/route"
import { POST as restoreRoute } from "@/app/v1/advertiser-orgs/[id]/members/[memberId]/restore/route"
import { POST as orgNoteRoute } from "@/app/v1/advertiser-orgs/[id]/notes/route"
import { POST as orgLiftRoute } from "@/app/v1/advertiser-orgs/[id]/restrictions/[restrictionId]/lift/route"
import { POST as suspendOrgRoute } from "@/app/v1/advertiser-orgs/[id]/restrictions/route"
import { POST as transferRoute } from "@/app/v1/advertiser-orgs/[id]/transfer-ownership/route"
import { POST as noteRoute } from "@/app/v1/users/[type]/[id]/notes/route"
import { POST as liftRoute } from "@/app/v1/users/[type]/[id]/restrictions/[restrictionId]/lift/route"
import { GET as standingRoute, POST as restrictRoute } from "@/app/v1/users/[type]/[id]/restrictions/route"
import { GET as personRoute } from "@/app/v1/users/[type]/[id]/route"
import { POST as signOutRoute } from "@/app/v1/users/[type]/[id]/sign-out/route"
import { GET as listRoute } from "@/app/v1/users/route"
import { phoneHash } from "@/lib/access/account-controls"
import { hashAdvertiserInviteToken } from "@/lib/advertiser/advertiser-invite-token"
import { keepingAnOwner } from "@/lib/advertiser/advertiser-org"

const databaseUrl = testDatabaseUrl()
const PRIVATE = "Private: card fraud"

describe("phoneHash", () => {
  /** Stored with the bans that stand. If this changes, those people are no longer recognised. */
  const STORED = "7132104d6aae9c3fac82095a42c2817952bca48e09d98d5bf4ac08218982fb90"

  it.each(["0712 345 678", "+254712345678", "254712345678", "712345678", "+254 712-345-678"])("keeps the hash of %s as it was", (phone) => {
    expect(phoneHash(phone)).toBe(STORED)
  })

  it.each(["+254 0712 345 678", "00254 712 345 678", "00254 0712 345 678"])("takes %s for the same number", (phone) => {
    expect(phoneHash(phone)).toBe(STORED)
  })

  it.each([null, "", "n/a", "0", "12345", "0000000000", "9999999999", "0712 345 678 / 0722 345 678"])("keeps no hash of %s, which is nobody's number", (phone) => {
    expect(phoneHash(phone)).toBeNull()
  })

  it("keeps other countries' numbers and landlines apart", () => {
    const hashes = ["+44 7712 345678", "+256 712 345 678", "020 123 4567"].map(phoneHash)
    expect(hashes).not.toContain(null)
    expect(new Set([...hashes, STORED]).size).toBe(4)
  })
})

describe.skipIf(!databaseUrl)("ops account controls", { timeout: 60_000 }, () => {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
  const tag = `controls-${Date.now()}`
  const [owner, member, driver] = [`${tag}-owner`, `${tag}-member`, `${tag}-driver`]
  const orgName = `${tag} Ltd`
  let org = 0
  let memberRole = 0

  type Handler = (req: Request, ctx: never) => Promise<Response>
  const call = async (handler: Handler, params: object, body?: object) => {
    const res = await handler(new Request("http://localhost/x", body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve(params) } as never)
    return { status: res.status, body: await res.json() }
  }
  const advertiser = (id: string) => ({ type: "customers", id })
  const aDriver = { type: "drivers", id: driver }
  const ban = (confirm: string) => ({ kind: "ban", reason: PRIVATE, publicMessage: "You broke our rules.", confirm })
  const hold = { kind: "payout_hold", reason: PRIVATE }
  const as = (role: string, ...permissions: string[]) => Object.assign(mocks.ops, { userId: "ops_admin", email: "admin@admobihq.com", role, permissions })
  const mine = { OR: [{ subject_id: { startsWith: tag } }, { subject_id: "" }] }
  const audits = () => prisma.auditEvent.findMany({ where: { OR: [{ summary: { contains: tag } }, { entity_id: { startsWith: tag } }, { org_id: org }] }, orderBy: { id: "asc" } })
  const members = async () => Object.fromEntries((await prisma.advertiserMember.findMany({ where: { org_id: org } })).map((m) => [m.clerk_user_id, m]))

  const clean = async () => {
    mine.OR[1] = { subject_id: String(org) }
    await prisma.accountRestriction.deleteMany({ where: mine })
    await prisma.accountNote.deleteMany({ where: mine })
    await prisma.auditEvent.deleteMany({ where: { OR: [{ summary: { contains: tag } }, { entity_id: { startsWith: tag } }, { org_id: org }] } })
    await prisma.customer.deleteMany({ where: { clerk_user_id: { startsWith: tag } } })
    await prisma.safetyIncident.deleteMany({ where: { driver_clerk_user_id: driver } })
    await prisma.customerPushToken.deleteMany({ where: { clerk_user_id: { startsWith: tag } } })
    await prisma.advertiserInvitation.deleteMany({ where: { org_id: org } })
    await prisma.advertiserMember.deleteMany({ where: { org_id: org } })
  }

  beforeAll(async () => {
    org = (await prisma.advertiserOrg.create({ data: { name: orgName } })).id
    memberRole = (await prisma.advertiserRole.findFirstOrThrow({ where: { org_id: null, name: "Member" } })).id
    await prisma.driverProfile.create({ data: { clerk_user_id: driver, full_name: `${tag} Driver`, status: "approved", city: "Nairobi" } })
  })
  beforeEach(async () => {
    await clean()
    vi.clearAllMocks()
    mocks.sendEmail.mockResolvedValue({ success: true })
    mocks.sendNotices.mockResolvedValue({})
    as("admin")
    for (const side of [mocks.customer, mocks.driver]) {
      Object.assign(side.state, { down: false, sessionsDown: false, revokeFails: false })
      side.people.clear()
      side.sessions.clear()
    }
    mocks.customer.people.set(owner, { id: owner, email: `${owner}@x.test`, fullName: `${tag} Owner`, phone: "+254712000111" })
    mocks.customer.people.set(member, { id: member, email: `${member}@x.test`, fullName: `${tag} Member` })
    mocks.driver.people.set(driver, { id: driver, email: `${owner}@x.test`, fullName: `${tag} Driver` })
    await prisma.advertiserMember.createMany({ data: [{ org_id: org, clerk_user_id: owner, is_owner: true }, { org_id: org, clerk_user_id: member, role_id: memberRole }] })
  })
  afterAll(async () => {
    await clean()
    await prisma.driverProfile.deleteMany({ where: { clerk_user_id: driver } })
    await prisma.advertiserOrg.deleteMany({ where: { id: org } })
    await prisma.$disconnect()
  })

  it("only admins ban, suspend, sign out, write notes and change teams", async () => {
    as("member", "campaigns", "payouts")
    const answers = await Promise.all([
      call(personRoute, advertiser(owner)),
      call(restrictRoute, advertiser(owner), ban(`${tag} Owner`)),
      call(restrictRoute, aDriver, { ...ban(`${tag} Driver`), kind: "suspend", endsOn: "2099-01-01" }),
      call(signOutRoute, advertiser(owner), {}),
      call(noteRoute, advertiser(owner), { kind: "note", body: "Hello there" }),
      call(suspendOrgRoute, { id: String(org) }, { kind: "suspend", reason: PRIVATE, publicMessage: "Unpaid.", confirm: orgName }),
      call(orgNoteRoute, { id: String(org) }, { kind: "note", body: "Hello there" }),
      call(restoreRoute, { id: String(org), memberId: "1" }, { roleId: memberRole }),
      call(resendRoute, { id: String(org), invitationId: "1" }, {}),
      call(transferRoute, { id: String(org) }, { memberId: 1, reason: "Because", confirm: orgName }),
      call(orgLiftRoute, { id: String(org), restrictionId: "1" }, { confirm: orgName }),
    ])
    expect(answers.map((a) => a.status)).toEqual(answers.map(() => 403))
    expect(await prisma.accountRestriction.count({ where: mine })).toBe(0)
  })

  it("someone with `payouts` holds and releases payouts, but can't lift a ban", async () => {
    const placedBan = await call(restrictRoute, aDriver, ban(`${tag} Driver`))
    as("member", "payouts")
    mocks.driver.state.down = true // Money doesn't wait for Clerk.
    const held = await call(restrictRoute, aDriver, hold)
    expect([held.status, held.body.signedOut, held.body.restriction.publicMessage]).toEqual([201, null, null])
    expect((await call(restrictRoute, aDriver, hold)).status).toBe(409)
    expect((await call(liftRoute, { ...aDriver, restrictionId: String(placedBan.body.restriction.id) }, { confirm: `${tag} Driver` })).status).toBe(403)
    expect((await call(liftRoute, { ...aDriver, restrictionId: String(held.body.restriction.id) }, {})).status).toBe(200)
    as("member", "campaigns")
    expect((await call(restrictRoute, aDriver, hold)).status).toBe(403)
  })

  it("a ban signs them out, forgets their phone, and is in the audit log without the private reason", async () => {
    mocks.customer.sessions.set(owner, ["s1", "s2"])
    await prisma.customerPushToken.create({ data: { expo_push_token: `ExponentPushToken[${tag}]`, clerk_user_id: owner } })
    const { status, body } = await call(restrictRoute, advertiser(owner), ban(`  ${tag.toUpperCase()} owner `))
    expect([status, body.signedOut, body.restriction.active]).toEqual([201, true, true])
    expect(mocks.customer.sessions.get(owner)).toEqual([])
    expect(await prisma.customerPushToken.count({ where: { clerk_user_id: owner } })).toBe(0)
    const rows = await audits()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ entity_type: "account_restriction", action: "create", actor_email: "admin@admobihq.com" })
    expect(JSON.stringify(rows)).not.toContain("Private")
    expect((await call(restrictRoute, advertiser(owner), ban(`${tag} Owner`))).status).toBe(409)
  })

  it("says so when they are blocked but still signed in, and Try again finishes it", async () => {
    mocks.customer.sessions.set(owner, ["s1"])
    mocks.customer.state.sessionsDown = true
    const banned = await call(restrictRoute, advertiser(owner), ban(`${tag} Owner`))
    expect([banned.status, banned.body.signedOut]).toEqual([201, false])
    mocks.customer.state.sessionsDown = false
    mocks.customer.state.revokeFails = true
    expect((await call(signOutRoute, advertiser(owner), {})).body).toEqual({ signedOut: false })
    mocks.customer.state.revokeFails = false
    expect((await call(signOutRoute, advertiser(owner), {})).body).toEqual({ signedOut: true })
  })

  it("changes nothing when Clerk can't be reached, the name is wrong, or nobody has that id", async () => {
    expect((await call(restrictRoute, advertiser(owner), ban("Someone Else"))).status).toBe(400)
    expect((await call(restrictRoute, advertiser(`${tag}-nobody`), ban("x y"))).status).toBe(404)
    // A driver's id means nobody on the advertiser side.
    expect((await call(restrictRoute, advertiser(driver), ban(`${tag} Driver`))).status).toBe(404)
    expect((await call(personRoute, { type: "ops", id: "ops_admin" })).status).toBe(404)
    mocks.customer.state.down = true
    expect((await call(restrictRoute, advertiser(owner), ban(`${tag} Owner`))).status).toBe(502)
    expect(await prisma.accountRestriction.count({ where: mine })).toBe(0)
  })

  it("nobody can ban themselves, by id or by email", async () => {
    mocks.ops.email = `${owner.toUpperCase()}@x.test`
    expect((await call(restrictRoute, advertiser(owner), ban(`${tag} Owner`))).status).toBe(400)
    expect((await call(restrictRoute, aDriver, ban(`${tag} Driver`))).status).toBe(400)
    expect(await prisma.accountRestriction.count({ where: mine })).toBe(0)
  })

  it("a driver with an open SOS stays signed in, so they can read the answer", async () => {
    mocks.driver.sessions.set(driver, ["s1"])
    await prisma.safetyIncident.create({ data: { driver_clerk_user_id: driver, type: "accident" } })
    expect((await call(restrictRoute, aDriver, ban(`${tag} Driver`))).body.signedOut).toBe(false)
    expect((await call(signOutRoute, aDriver, {})).status).toBe(409)
    expect(mocks.driver.sessions.get(driver)).toEqual(["s1"])
  })

  it("a suspension that ended makes room for a new one, and both stay in the history", async () => {
    await prisma.accountRestriction.create({
      data: { subject_type: "customer", subject_id: owner, kind: "suspend", reason: PRIVATE, public_message: "x", ends_at: new Date(Date.now() - 1000), created_by_clerk_id: "o", created_by_email: "o@admobihq.com" },
    })
    const tomorrow = nairobiDay(new Date(Date.now() + 86_400_000))
    expect((await call(restrictRoute, advertiser(owner), { ...ban(`${tag} Owner`), kind: "suspend", endsOn: nairobiDay(new Date()) })).status).toBe(400)
    const again = await call(restrictRoute, advertiser(owner), { ...ban(`${tag} Owner`), kind: "suspend", endsOn: tomorrow })
    expect([again.status, again.body.restriction.endsAt]).toEqual([201, new Date(`${tomorrow}T00:00:00+03:00`).toISOString()])
    const person = (await call(personRoute, advertiser(owner))).body as AccountPersonDto
    expect(person.restrictions.map((r) => r.active)).toEqual([true, false])
    expect(person.timeline.map((t) => t.kind).sort()).toEqual(["joined", "lifted", "restricted", "restricted"])
    expect(person.timeline.find((t) => t.kind === "lifted")?.title).toBe("Ended by itself: Suspended")
  })

  it("lifting needs the name, happens once, and only on the right person", async () => {
    const { id } = (await call(restrictRoute, advertiser(owner), ban(`${tag} Owner`))).body.restriction
    const lift = (who: object, confirm?: string) => call(liftRoute, { ...who, restrictionId: String(id) }, confirm ? { confirm } : {})
    expect((await lift(advertiser(owner))).status).toBe(400)
    expect((await lift(advertiser(member), `${tag} Member`)).status).toBe(404)
    expect((await lift(advertiser(owner), `${owner}@x.test`)).body).toMatchObject({ active: false, liftedByEmail: "admin@admobihq.com" })
    expect((await lift(advertiser(owner), `${tag} Owner`)).status).toBe(409)
  })

  it("forgets the email and phone of a ban once it's lifted", async () => {
    const { id } = (await call(restrictRoute, advertiser(owner), ban(`${tag} Owner`))).body.restriction
    const hashes = () => prisma.accountRestriction.findUniqueOrThrow({ where: { id }, select: { email_hash: true, phone_hash: true } })
    expect(await hashes()).toEqual({ email_hash: expect.any(String), phone_hash: expect.any(String) })
    await call(liftRoute, { ...advertiser(owner), restrictionId: String(id) }, { confirm: `${tag} Owner` })
    expect(await hashes()).toEqual({ email_hash: null, phone_hash: null })
  })

  it("still shows what stands against someone who deleted their account, and lifts it by user id", async () => {
    const { id } = (await call(restrictRoute, advertiser(owner), ban(`${tag} Owner`))).body.restriction
    mocks.customer.people.delete(owner)
    expect((await call(personRoute, advertiser(owner))).status).toBe(404)
    const standing = await call(standingRoute, advertiser(owner))
    expect(standing).toMatchObject({ status: 200, body: [{ id, kind: "ban", active: true, reason: PRIVATE }] })
    // The way there: someone else with the same email.
    expect((await call(personRoute, aDriver)).body.repeatSignup).toMatchObject({ matched: "email", account: { type: "customers", id: owner } })
    const lift = (confirm: string) => call(liftRoute, { ...advertiser(owner), restrictionId: String(id) }, { confirm })
    expect((await lift(`${tag} Owner`)).status).toBe(400)
    expect((await lift(owner)).status).toBe(200)
    expect((await call(standingRoute, advertiser(owner))).body).toEqual([])
    as("member", "payouts")
    expect((await call(standingRoute, advertiser(owner))).status).toBe(403)
  })

  it("shows the other account, a repeat sign-up and the only owner, and flags block nobody", async () => {
    const page = async (who: object) => (await call(personRoute, who)).body as AccountPersonDto
    expect(await page(advertiser(owner))).toMatchObject({
      user: { restriction: null, company: orgName }, org: { id: org, isOwner: true, soleOwner: true }, otherAccount: { type: "drivers", id: driver }, repeatSignup: null, isStaffEmail: false,
    })
    await call(restrictRoute, advertiser(owner), ban(`${tag} Owner`))
    expect(await page(aDriver)).toMatchObject({ user: { restriction: null }, org: null, driver: { status: "approved", city: "Nairobi" }, repeatSignup: { matched: "email" } })
    // The same number, written the local way.
    mocks.customer.people.set(member, { id: member, email: `${member}@x.test`, fullName: `${tag} Member`, phone: "0712000111" })
    expect((await page(advertiser(member))).repeatSignup).toMatchObject({ matched: "phone" })
    const { users } = (await call(((_r: Request) => listRoute(new Request("http://localhost/v1/users?type=customers"))) as never, {})).body
    expect(users.map((u: { id: string; restriction: string | null }) => [u.id, u.restriction])).toEqual([[owner, "ban"], [member, null]])
  })

  it("matches the phone numbers we keep ourselves, because signing up doesn't ask for one", async () => {
    await prisma.driverProfile.update({ where: { clerk_user_id: driver }, data: { phone: "+254 722 333 444" } })
    await prisma.customer.create({ data: { email: `${tag}@x.test`, clerk_user_id: member, phone: "0722333444" } })
    mocks.driver.people.set(driver, { id: driver, email: `${driver}@x.test`, fullName: `${tag} Driver` })
    await call(restrictRoute, aDriver, ban(`${tag} Driver`))
    expect(((await call(personRoute, advertiser(member))).body as AccountPersonDto).repeatSignup).toMatchObject({ matched: "phone" })
  })

  it("still bans when Clerk is down, if the user id is typed, and when the SOS check fails", async () => {
    mocks.customer.state.down = true
    mocks.customer.state.sessionsDown = true
    const refused = await call(restrictRoute, advertiser(owner), ban(`${tag} Owner`))
    expect([refused.status, refused.body.code]).toEqual([502, "sign_in_service_down"])
    expect(refused.body.error).toContain("type their user id instead of their name")
    // The page can't be read either, and says which service is down. Nothing but a ban has this way round.
    expect((await call(personRoute, advertiser(owner))).body.code).toBe("sign_in_service_down")
    const suspended = await call(restrictRoute, advertiser(owner), { ...ban(owner), kind: "suspend", endsOn: nairobiDay(new Date(Date.now() + 3 * 86_400_000)) })
    expect([suspended.status, suspended.body.error]).toEqual([502, expect.not.stringContaining("user id")])
    const banned = await call(restrictRoute, advertiser(owner), ban(owner))
    expect([banned.status, banned.body.signedOut]).toEqual([201, false])
    mocks.ops.userId = member
    expect((await call(restrictRoute, advertiser(member), ban(member))).status).toBe(400)
    as("admin")
    const { prisma: app } = await import("@/lib/prisma")
    const read = vi.spyOn(app.safetyIncident, "count").mockRejectedValue(new Error("db down"))
    const driverBan = await call(restrictRoute, aDriver, ban(`${tag} Driver`))
    read.mockRestore()
    expect([driverBan.status, driverBan.body.signedOut]).toEqual([201, false])
  })

  it("takes the name ops sees on the page, also when the person gave none or the organization has none", async () => {
    mocks.customer.people.set(owner, { id: owner, email: `${owner}@x.test`, fullName: "" })
    const shown = ((await call(personRoute, advertiser(owner))).body as AccountPersonDto).user.name
    expect((await call(restrictRoute, advertiser(owner), ban(shown))).status).toBe(201)
    await prisma.advertiserOrg.update({ where: { id: org }, data: { name: "" } })
    try {
      const body = { kind: "suspend", reason: PRIVATE, publicMessage: "Unpaid invoices.", confirm: orgConfirmName({ id: org, name: "" }) }
      expect((await call(suspendOrgRoute, { id: String(org) }, body)).status).toBe(201)
    } finally {
      await prisma.advertiserOrg.update({ where: { id: org }, data: { name: orgName } })
    }
  })

  it("a double click saves and sends one warning", async () => {
    const warn = (body: string) => call(noteRoute, aDriver, { kind: "warning", body })
    const both = await Promise.all([warn("Keep it on."), warn("Keep it on.")])
    expect(both.map((r) => r.status)).toEqual([201, 201])
    expect(both[0]!.body.id).toBe(both[1]!.body.id)
    await vi.waitFor(() => expect(mocks.sendNotices).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(mocks.sendNotices).toHaveBeenCalledTimes(1)
    expect(await audits()).toHaveLength(1)
    await warn("Something else.")
    await prisma.accountNote.updateMany({ where: { subject_id: driver }, data: { created_at: new Date(Date.now() - 3 * 60_000) } })
    await warn("Keep it on.")
    expect(await prisma.accountNote.count({ where: { subject_id: driver } })).toBe(3)
  })

  it("a second owner who is banned doesn't count", async () => {
    await prisma.advertiserMember.updateMany({ where: { clerk_user_id: member }, data: { is_owner: true, role_id: null } })
    const sole = async () => ((await call(personRoute, advertiser(owner))).body as AccountPersonDto).org?.soleOwner
    expect(await sole()).toBe(false)
    await call(restrictRoute, advertiser(member), ban(`${tag} Member`))
    expect(await sole()).toBe(true)
    const now = await members()
    expect(await keepingAnOwner(org, now[owner]!.id, async () => "left")).toBeNull()
    expect(await keepingAnOwner(org, now[member]!.id, async () => "left")).toBe("left")
  })

  it("a note stays with staff; a warning is also sent, as written", async () => {
    await call(noteRoute, advertiser(owner), { kind: "note", body: "Called twice" })
    expect(mocks.sendNotices).not.toHaveBeenCalled()
    await call(noteRoute, aDriver, { kind: "warning", body: "Please keep the screen on." })
    await call(orgNoteRoute, { id: String(org) }, { kind: "warning", body: "Artwork rules." })
    await vi.waitFor(() => expect(mocks.sendNotices).toHaveBeenCalledTimes(2))
    const sent = mocks.sendNotices.mock.calls.flatMap(([notices]) => notices)
    expect(sent).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "account_warning", audience: "driver", clerkUserId: driver, inbox: expect.objectContaining({ body: "Please keep the screen on." }) }),
      expect.objectContaining({ kind: "account_warning", audience: "customer", clerkUserId: owner, orgId: org }),
    ]))
    expect(sent).toHaveLength(2)
    const page = (await call(personRoute, advertiser(owner))).body as AccountPersonDto
    expect(page.notes.map((n) => [n.kind, n.body])).toEqual([["note", "Called twice"]])
  })

  describe("organizations", () => {
    const suspend = () => call(suspendOrgRoute, { id: String(org) }, { kind: "suspend", reason: PRIVATE, publicMessage: "Unpaid invoices.", confirm: orgName })

    it("are suspended and released by name, and admins see it all on the page", async () => {
      expect((await call(suspendOrgRoute, { id: String(org) }, { kind: "ban", reason: PRIVATE, publicMessage: "No.", confirm: orgName })).status).toBe(400)
      const { status, body } = await suspend()
      expect([status, body.signedOut, body.restriction.endsAt]).toEqual([201, null, null])
      expect((await suspend()).status).toBe(409)
      const page = (await call(orgRoute, { id: String(org) })).body as OpsAdvertiserOrgDetailDto
      expect(page.history?.restrictions).toMatchObject([{ kind: "suspend", active: true, reason: PRIVATE }])
      expect(page.roles?.some((r) => r.id === memberRole)).toBe(true)
      as("member", "campaigns")
      const limited = await call(orgRoute, { id: String(org) })
      expect(limited.status).toBe(200)
      expect(JSON.stringify(limited.body)).not.toContain("Private")
      expect(limited.body).not.toHaveProperty("history")
      as("admin")
      const lift = (confirm: string) => call(orgLiftRoute, { id: String(org), restrictionId: String(body.restriction.id) }, { confirm })
      expect((await lift("wrong")).status).toBe(400)
      expect((await lift(orgName)).status).toBe(200)
    })

    it("a removed member comes back with a role, never as an owner, and only once", async () => {
      const row = (await members())[member]!
      await prisma.advertiserMember.update({ where: { id: row.id }, data: { removed_at: new Date() } })
      const page = (await call(orgRoute, { id: String(org) })).body as OpsAdvertiserOrgDetailDto
      expect(page.removedMembers).toMatchObject([{ id: row.id, email: `${member}@x.test`, roleName: "Member" }])
      const restore = (roleId = memberRole) => call(restoreRoute, { id: String(org), memberId: String(row.id) }, { roleId })
      expect((await restore(999_999_999)).status).toBe(400)
      expect(await restore()).toEqual({ status: 200, body: { success: true } })
      expect((await members())[member]).toMatchObject({ removed_at: null, is_owner: false, role_id: memberRole })
      expect((await restore()).status).toBe(409)
    })

    it("an invitation is sent again with a new link, and keeps the old one if the email fails", async () => {
      const old = hashAdvertiserInviteToken(`${tag}-old`)
      const invitation = await prisma.advertiserInvitation.create({ data: { org_id: org, email: `${tag}-new@x.test`, role_id: memberRole, token_hash: old, expires_at: new Date(Date.now() - 1000), invited_by_clerk_user_id: owner } })
      const resend = () => call(resendRoute, { id: String(org), invitationId: String(invitation.id) }, {})
      const row = () => prisma.advertiserInvitation.findUniqueOrThrow({ where: { id: invitation.id } })
      // The new link and its audit row are saved before the email goes.
      let saved = 0
      mocks.sendEmail.mockImplementationOnce(async () => {
        saved = (await audits()).length
        return { success: false }
      })
      expect((await resend()).status).toBe(502)
      expect([saved, (await audits()).map((r) => r.entity_type)]).toEqual([1, ["advertiser_invitation", "advertiser_invitation"]])
      expect(await row()).toMatchObject({ token_hash: old, expires_at: invitation.expires_at })
      expect((await resend()).status).toBe(200)
      const token = /invitations\/([\w-]+)/.exec(mocks.sendEmail.mock.calls[1]![2])![1]!
      expect((await row()).token_hash).toBe(hashAdvertiserInviteToken(token))
      expect((await row()).expires_at.getTime()).toBeGreaterThan(Date.now())
      await suspend()
      expect((await resend()).status).toBe(409)
      await prisma.advertiserInvitation.update({ where: { id: invitation.id }, data: { declined_at: new Date() } })
      expect((await resend()).status).toBe(409)
      expect(mocks.sendEmail).toHaveBeenCalledTimes(2)
    })

    it("a booking's ownership link goes again as what it is", async () => {
      await prisma.advertiserMember.deleteMany({ where: { org_id: org } })
      const email = `${tag}-claim@x.test`
      const campaign = await prisma.campaign.create({ data: { org_id: org, name: `${tag} launch`, status: "approved", contact_email: email, booked_by_ops_id: "ops" } })
      const invitation = await prisma.advertiserInvitation.create({ data: { org_id: org, email, makes_owner: true, token_hash: `${tag}-claim`, expires_at: new Date(Date.now() + 1000) } })
      expect((await call(resendRoute, { id: String(org), invitationId: String(invitation.id) }, {})).status).toBe(200)
      const [to, subject, html] = mocks.sendEmail.mock.calls[0]!
      expect([to, subject]).toEqual([email, "Track your Admobi campaign"])
      expect(html).toContain(campaign.name)
      const { expires_at } = await prisma.advertiserInvitation.findUniqueOrThrow({ where: { id: invitation.id } })
      expect(expires_at.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000)
      await prisma.campaign.delete({ where: { id: campaign.id } })
    })

    it("ownership moves to a member who isn't banned, and both are told who did it", async () => {
      const now = await members()
      const transfer = (memberId: number, confirm = orgName) => call(transferRoute, { id: String(org) }, { memberId, reason: "The owner left", confirm })
      expect((await transfer(now[member]!.id, "wrong")).status).toBe(400)
      expect((await transfer(now[owner]!.id)).status).toBe(409)
      const banned = await call(restrictRoute, advertiser(member), ban(`${tag} Member`))
      expect((await transfer(now[member]!.id)).status).toBe(409)
      await call(liftRoute, { ...advertiser(member), restrictionId: String(banned.body.restriction.id) }, { confirm: `${tag} Member` })
      await call(restrictRoute, advertiser(owner), ban(`${tag} Owner`))
      expect((await transfer(now[member]!.id)).status).toBe(200)
      expect(await members()).toMatchObject({ [owner]: { is_owner: false, role_id: memberRole }, [member]: { is_owner: true, role_id: null } })
      await vi.waitFor(() => expect(mocks.sendNotices).toHaveBeenCalledTimes(1))
      expect(mocks.sendNotices.mock.calls[0]![0].map((n: { clerkUserId: string; inbox: { body: string } }) => [n.clerkUserId, n.inbox.body.startsWith("Admobi")])).toEqual([[member, true], [owner, true]])
      expect(JSON.stringify(await audits())).not.toContain("The owner left")
      const page = (await call(orgRoute, { id: String(org) })).body as OpsAdvertiserOrgDetailDto
      expect(page.history?.notes[0]?.body).toContain("The owner left")
    })
  })

  it("every change is in the audit log under a type it knows", async () => {
    const now = await members()
    await call(noteRoute, advertiser(owner), { kind: "note", body: PRIVATE })
    await call(signOutRoute, advertiser(owner), {})
    const held = await call(restrictRoute, aDriver, hold)
    await call(liftRoute, { ...aDriver, restrictionId: String(held.body.restriction.id) }, {})
    await call(transferRoute, { id: String(org) }, { memberId: now[member]!.id, reason: "The owner left", confirm: orgName })
    const rows = await audits()
    expect(rows.map((r) => r.entity_type)).toEqual(["account_note", "platform_user", "account_restriction", "account_restriction", "advertiser_org"])
    for (const row of rows) expect(AUDIT_ENTITY_TYPES).toContain(row.entity_type)
    expect(rows.every((r) => r.actor_type === "ops_user" && r.actor_email === "admin@admobihq.com")).toBe(true)
    expect(JSON.stringify(rows)).not.toContain("Private")
  })
})
