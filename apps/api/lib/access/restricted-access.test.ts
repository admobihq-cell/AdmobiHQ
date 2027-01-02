import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"

/** The real guards and routes, from the bearer token down. Only sign-in checks, emails and pushes are stand-ins. */
let signedIn: { app: "customer" | "driver"; userId: string } | null = null
const KEYS = { customer: "sk_customer", driver: "sk_driver" }

vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers(signedIn ? { authorization: "Bearer t" } : {})) }))
vi.mock("@clerk/backend", async () => ({
  ...(await vi.importActual<typeof import("@clerk/backend")>("@clerk/backend")),
  verifyToken: vi.fn(async (_token: string, { secretKey }: { secretKey?: string }) => {
    if (!signedIn || secretKey !== KEYS[signedIn.app]) throw new Error("not this app's token")
    return { sub: signedIn.userId, fva: [0, -1] }
  }),
}))
const clerkUser = (id: string) => ({
  id,
  firstName: "Test",
  lastName: null,
  username: null,
  unsafeMetadata: {},
  primaryEmailAddressId: "e",
  emailAddresses: [{ id: "e", emailAddress: `${id}@example.test` }],
  primaryEmailAddress: { emailAddress: `${id}@example.test` },
  hasImage: false,
  phoneNumbers: [],
  externalAccounts: [],
  createdAt: 0,
})
const fakeClerk = vi.hoisted(() => () => ({ sessions: { getSessionList: async () => ({ data: [] }) }, users: { getUser: vi.fn(), getUserList: vi.fn(), deleteUser: vi.fn() } }))
vi.mock("@/lib/customer/customer-clerk", () => ({
  customerClerkClient: fakeClerk(),
  getCustomerEmail: vi.fn(async (id: string) => `${id}@example.test`),
  getCustomerName: vi.fn(async () => "Test"),
  getCustomerCompanyName: vi.fn(async () => "Test Co"),
  defaultOrgName: vi.fn(async () => "My Organization"),
}))
vi.mock("@/lib/driver/driver-clerk", () => ({ driverClerkClient: fakeClerk(), getDriverEmail: vi.fn(async () => null) }))
const liveOrgs = vi.hoisted(() => new Map<string, number>())
vi.mock("@/lib/realtime", async () => ({
  ...(await vi.importActual<typeof import("@/lib/realtime")>("@/lib/realtime")),
  liveRedis: () => ({}),
  publishLive: async () => undefined,
  readLiveOrgId: async (id: string) => liveOrgs.get(id) ?? null,
  writeLiveOrgId: async (id: string, org: number) => void liveOrgs.set(id, org),
  forgetLiveOrgId: async (id: string) => void liveOrgs.delete(id),
}))
vi.mock("@/lib/live-stream", () => ({ liveStreamResponse: () => new Response("") }))
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: vi.fn(async () => null) }))
vi.mock("@/lib/email/send-email", () => ({ sendEmail: vi.fn(async () => ({ success: true })), sendAdminEmail: vi.fn(), sendEmailBatch: vi.fn() }))
vi.mock("@/lib/push/ops-alerts", () => ({ notifyOpsStaffAlert: vi.fn(async () => undefined) }))
vi.mock("@/lib/push/expo-push", () => ({ sendExpoPushMessages: vi.fn(async () => ({ outcomes: [], invalidTokens: [] })) }))
vi.mock("@/lib/safety/escalation-queue", () => ({ scheduleEscalation: vi.fn(async () => undefined) }))
vi.mock("@/lib/notifications/account-notices", () => ({ sendWelcome: vi.fn(), notifyRoleChanged: vi.fn(), notifyMemberRemoved: vi.fn(), notifyOwnershipTransferred: vi.fn() }))

import { customerClerkClient } from "@/lib/customer/customer-clerk"
import { driverClerkClient } from "@/lib/driver/driver-clerk"
import { generateAdvertiserInviteToken, hashAdvertiserInviteToken } from "@/lib/advertiser/advertiser-invite-token"
import { prisma as appPrisma } from "@/lib/prisma"
import { forgetRestrictions } from "./restrictions"

const databaseUrl = testDatabaseUrl()
const post = (body?: unknown) => new Request("http://localhost", { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) })
const get = (query = "") => new Request(`http://localhost/${query}`)
const at = <T extends Record<string, string>>(params: T) => ({ params: Promise.resolve(params) })

describe.skipIf(!databaseUrl)("what a restricted person can still do", { timeout: 60_000 }, () => {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
  const tag = `restricted-${Date.now()}`
  const driver = `${tag}-driver`
  const owner = `${tag}-owner`
  const other = `${tag}-other`
  const invitee = `${tag}-invitee`
  const orgIds: number[] = []
  let orgId = 0
  let otherOrgId = 0
  let roleId = 0

  const restrict = async (subject_type: string, subject_id: string, over: object = {}) => {
    const row = await prisma.accountRestriction.create({
      data: {
        subject_type,
        subject_id,
        kind: subject_type === "org" ? "suspend" : "ban",
        reason: "Private: staff only",
        public_message: "You broke our rules.",
        created_by_clerk_id: "ops_1",
        created_by_email: "ops@admobihq.com",
        ...over,
      },
    })
    forgetRestrictions()
    return row
  }
  const as = (app: "customer" | "driver", userId: string) => void (signedIn = { app, userId })

  beforeAll(async () => {
    process.env.CUSTOMER_CLERK_SECRET_KEY = KEYS.customer
    process.env.DRIVER_CLERK_SECRET_KEY = KEYS.driver
    process.env.PAYSTACK_CALLBACK_URL = "https://app.test/billing/payment-return"
    for (const client of [customerClerkClient, driverClerkClient]) {
      vi.mocked(client.users.getUser).mockImplementation((async (id: string) => clerkUser(id)) as never)
      vi.mocked(client.users.getUserList).mockResolvedValue({ data: [], totalCount: 0 } as never)
    }
    orgId = (await prisma.advertiserOrg.create({ data: { name: tag, members: { create: { clerk_user_id: owner, is_owner: true } } } })).id
    otherOrgId = (await prisma.advertiserOrg.create({ data: { name: `${tag} other`, members: { create: { clerk_user_id: other, is_owner: true } } } })).id
    orgIds.push(orgId, otherOrgId)
    roleId = (await prisma.advertiserRole.create({ data: { org_id: otherOrgId, name: "Member", permissions: ["campaigns:read"] } })).id
  })
  beforeEach(async () => {
    signedIn = null
    vi.restoreAllMocks()
    await prisma.accountRestriction.deleteMany({ where: { reason: "Private: staff only" } })
    forgetRestrictions()
  })
  afterAll(async () => {
    await prisma.accountRestriction.deleteMany({ where: { reason: "Private: staff only" } })
    await prisma.safetyIncident.deleteMany({ where: { driver_clerk_user_id: driver } })
    await prisma.driverProfile.deleteMany({ where: { clerk_user_id: driver } })
    await prisma.supportCase.deleteMany({ where: { OR: [{ org_id: { in: orgIds } }, { driver_clerk_user_id: driver }] } })
    await prisma.walletTransaction.deleteMany({ where: { org_id: { in: orgIds } } })
    await prisma.campaign.deleteMany({ where: { org_id: { in: orgIds } } })
    await prisma.customer.deleteMany({ where: { clerk_user_id: { in: [owner, other, invitee] } } })
    await prisma.advertiserOrg.deleteMany({ where: { OR: [{ id: { in: orgIds } }, { members: { some: { clerk_user_id: { in: [owner, other, invitee] } } } }] } })
    await prisma.$disconnect()
  })

  const invite = async (over: object = {}) => {
    const token = generateAdvertiserInviteToken()
    await prisma.advertiserInvitation.deleteMany({ where: { org_id: otherOrgId } })
    await prisma.advertiserInvitation.create({
      data: { org_id: otherOrgId, email: `${invitee}@example.test`, role_id: roleId, token_hash: hashAdvertiserInviteToken(token), expires_at: new Date(Date.now() + 86_400_000), ...over },
    })
    return token
  }
  const accept = async (token: string, body: unknown = {}) => (await import("@/app/v1/customer/org/invitations/accept/[token]/route")).POST(post(body), at({ token }))

  const expectRestricted = async (res: Response, scope: "person" | "org") => {
    const body = await res.json()
    expect([res.status, body.code, body.restriction?.scope]).toEqual([403, "account_restricted", scope])
    expect(JSON.stringify(body)).not.toContain("Private")
  }

  it("a banned driver can send an SOS, add to it and read the answers, but not change their profile", async () => {
    await restrict("driver", driver)
    as("driver", driver)
    const { POST, GET } = await import("@/app/v1/driver/sos/route")
    const filed = await POST(post({ type: "accident", channel: "driver-mobile", description: "Help" }))
    expect(filed.status).toBe(201)
    const id = String((await filed.json()).data.id)
    expect((await GET()).status).toBe(200)
    const message = await import("@/app/v1/driver/sos/[id]/messages/route")
    expect((await message.POST(post({ body: "Near the roundabout" }), at({ id }))).status).toBe(201)
    const location = await import("@/app/v1/driver/sos/[id]/location/route")
    expect((await location.POST(post({ lat: -1.29, lng: 36.82, accuracy_m: 5 }), at({ id }))).status).toBeLessThan(300)
    const one = await import("@/app/v1/driver/sos/[id]/route")
    expect((await one.GET(get(), at({ id }))).status).toBe(200)

    const profile = await import("@/app/v1/driver/profile/route")
    await expectRestricted(await profile.PATCH(post({ full_name: "New" })), "person")
    await expectRestricted(await (await import("@/app/v1/driver/profile/submit/route")).POST(), "person")
    expect((await (await import("@/app/v1/driver/payouts/route")).GET()).status).toBe(200)
  })

  it("an SOS goes through when the restrictions can't be read, and other routes answer 503, not signed out", async () => {
    as("driver", driver)
    const read = vi.spyOn(appPrisma.accountRestriction, "findMany").mockRejectedValue(new Error("db down"))
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    const { POST } = await import("@/app/v1/driver/sos/route")
    expect((await POST(post({ type: "accident", channel: "driver-mobile" }))).status).toBe(201)
    expect(read).not.toHaveBeenCalled()
    const profile = await import("@/app/v1/driver/profile/route")
    expect((await profile.PATCH(post({ full_name: "New" }))).status).toBe(503)

    as("customer", owner)
    const support = await import("@/app/v1/public/support/route")
    const sent = await support.POST(post({ contact_name: "A", contact_email: "a@example.test", subject: "Appeal", message: "Please look again", body: "Please look again", channel: "customer-web", category: "other" }))
    expect([sent.status, sent.status < 300 ? null : await sent.json()]).toEqual([201, null])
    expect((await prisma.supportCase.findFirstOrThrow({ where: { subject: "Appeal", org_id: orgId } })).customer_id).not.toBeNull()
    expect((await (await import("@/app/v1/customer/finance/invoices/route")).GET()).status).toBe(200)
  })

  it("a banned advertiser keeps receipts, refund requests, export and the reason, and can't start anything", async () => {
    await restrict("customer", owner)
    await prisma.walletTransaction.create({ data: { org_id: orgId, kind: "top_up", amount_kes: 500, provider: "manual", description: tag, occurred_at: new Date() } })
    as("customer", owner)
    expect((await (await import("@/app/v1/customer/finance/invoices/route")).GET()).status).toBe(200)
    expect((await (await import("@/app/v1/customer/finance/documents/route")).GET()).status).toBe(200)
    const refund = await import("@/app/v1/customer/payments/refund-request/route")
    expect((await refund.POST(post({ amountKes: 100 }))).status).toBe(201)
    const exported = await import("@/app/v1/customer/privacy/export/route")
    expect((await exported.GET(get("?sections=account"))).status).toBe(200)
    expect((await (await import("@/app/v1/customer/org/deletion-status/route")).GET()).status).toBe(200)

    const status = await (await import("@/app/v1/customer/account-status/route")).GET()
    expect(await status.json()).toEqual({ restriction: { scope: "person", kind: "ban", message: "You broke our rules.", endsAt: null } })

    const campaigns = await import("@/app/v1/customer/campaigns/route")
    await expectRestricted(await campaigns.POST(post({ name: "New" })), "person")
    await expectRestricted(await campaigns.GET(), "person")
    await expectRestricted(await (await import("@/app/v1/customer/payments/top-up/route")).POST(post({ amountKes: 100 })), "person")
  })

  it("a banned person can read their announcements and mark them as read, on the web and the phone", async () => {
    await restrict("customer", owner)
    await restrict("driver", driver)
    const routes = {
      customer: [
        [await import("@/app/v1/customer/announcements/route"), await import("@/app/v1/customer/announcements/[id]/route"), await import("@/app/v1/customer/announcements/read/route")],
        [await import("@/app/v1/customer/mobile-announcements/route"), await import("@/app/v1/customer/mobile-announcements/[id]/route"), await import("@/app/v1/customer/mobile-announcements/read/route")],
      ],
      driver: [
        [await import("@/app/v1/driver/announcements/route"), await import("@/app/v1/driver/announcements/[id]/route"), await import("@/app/v1/driver/announcements/read/route")],
        [await import("@/app/v1/driver/mobile-announcements/route"), await import("@/app/v1/driver/mobile-announcements/[id]/route"), await import("@/app/v1/driver/mobile-announcements/read/route")],
      ],
    } as const
    for (const app of ["customer", "driver"] as const) {
      as(app, app === "customer" ? owner : driver)
      for (const [list, one, all] of routes[app]) {
        expect((await list.GET(get())).status).toBe(200)
        // Past the guard: there is just no such announcement.
        expect((await one.PATCH(post({ read: true }), at({ id: "999999999" }))).status).toBe(404)
        expect((await all.PATCH()).status).toBe(200)
      }
    }
  })

  it("members of a suspended organization can look, but not create, pay or invite", async () => {
    await restrict("org", String(orgId))
    as("customer", owner)
    const campaigns = await import("@/app/v1/customer/campaigns/route")
    expect((await campaigns.GET()).status).toBe(200)
    await expectRestricted(await campaigns.POST(post({ name: "New" })), "org")
    await expectRestricted(await (await import("@/app/v1/customer/payments/top-up/route")).POST(post({ amountKes: 100 })), "org")
    const members = await import("@/app/v1/customer/org/members/route")
    expect((await members.GET()).status).toBe(200)
    await expectRestricted(await members.POST(post({ email: "x@example.test", roleId })), "org")
    const status = await (await import("@/app/v1/customer/account-status/route")).GET()
    expect((await status.json()).restriction).toMatchObject({ scope: "org", kind: "suspend" })

    as("customer", other)
    expect((await (await import("@/app/v1/customer/account-status/route")).GET().then((r) => r.json())).restriction).toBeNull()
  })

  it("a suspended organization can decline a quote, not accept one", async () => {
    await restrict("org", String(orgId))
    as("customer", owner)
    const { POST } = await import("@/app/v1/customer/finance/documents/[id]/decision/route")
    await expectRestricted(await POST(post({ decision: "accepted" }), at({ id: "999999999" })), "org")
    // Past the guard: there is just no such quote.
    expect((await POST(post({ decision: "declined", reason: "Too expensive" }), at({ id: "999999999" }))).status).toBe(404)
  })

  it("live updates stop for a banned advertiser, and go on for a suspended organization and a driver", async () => {
    const customerLive = await import("@/app/v1/customer/live/route")
    const { signOutEverywhere } = await import("./account-controls")
    as("customer", owner)
    expect((await customerLive.GET(get())).status).toBe(200)
    await restrict("org", String(orgId))
    liveOrgs.clear()
    expect((await customerLive.GET(get())).status).toBe(200)
    await restrict("customer", owner)
    // A reconnect doesn't ask the database, so the ban has to clear what it goes by.
    expect((await customerLive.GET(get())).status).toBe(200)
    await signOutEverywhere("customer", owner, { userId: "ops", email: "ops@admobihq.com" })
    await expectRestricted(await customerLive.GET(get()), "person")
    await prisma.auditEvent.deleteMany({ where: { entity_id: owner } })

    await restrict("driver", driver)
    as("driver", driver)
    expect((await (await import("@/app/v1/driver/live/route")).GET(get())).status).toBe(200)
  })

  it("lets a person in once their suspension has ended, with no job", async () => {
    await restrict("customer", owner, { kind: "suspend", ends_at: new Date(Date.now() - 1000) })
    await restrict("driver", driver, { kind: "suspend", ends_at: new Date(Date.now() + 1500) })
    as("customer", owner)
    expect((await (await import("@/app/v1/customer/campaigns/route")).GET()).status).toBe(200)
    as("driver", driver)
    const { GET } = await import("@/app/v1/driver/search/route")
    await expectRestricted(await GET(get()), "person")
    await new Promise((resolve) => setTimeout(resolve, 1600))
    // Straight from the cache: nobody had to lift it.
    expect((await GET(get())).status).toBe(200)
  })

  it("keeps the same person's two accounts apart", async () => {
    await restrict("driver", owner)
    as("customer", owner)
    expect((await (await import("@/app/v1/customer/campaigns/route")).GET()).status).toBe(200)
  })

  describe("invitations", () => {
    it("a banned person can't join, and can still say no", async () => {
      await restrict("customer", invitee)
      as("customer", invitee)
      const token = await invite()
      await expectRestricted(await accept(token), "person")
      expect(await prisma.advertiserMember.count({ where: { clerk_user_id: invitee } })).toBe(0)
      const decline = await import("@/app/v1/customer/org/invitations/decline/[token]/route")
      expect((await decline.POST(post(), at({ token }))).status).toBe(200)
    })

    it("nobody joins a suspended organization, and they aren't told why", async () => {
      await restrict("org", String(otherOrgId))
      as("customer", invitee)
      const res = await accept(await invite())
      expect(res.status).toBe(409)
      expect(JSON.stringify(await res.json())).not.toMatch(/broke our rules|suspend/i)
      expect(await prisma.advertiserInvitation.count({ where: { org_id: otherOrgId, accepted_at: null } })).toBe(1)
    })

    it("the owner of a suspended organization can't swap it for another one", async () => {
      await restrict("org", String(orgId))
      as("customer", owner)
      await expectRestricted(await accept(await invite({ email: `${owner}@example.test` }), { leaveSoleOrg: true }), "org")
      expect((await prisma.advertiserMember.findUniqueOrThrow({ where: { clerk_user_id: owner } })).org_id).toBe(orgId)
    })
  })

  describe("a suspension placed at the same moment as", () => {
    const actor = { userId: "ops", email: "ops@admobihq.com" }
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
    /** Holds the organization, lets `first` and then `second` queue for it, and lets go. */
    const inOrder = async <A, B>(id: number, first: () => Promise<A>, second: () => Promise<B>): Promise<[PromiseSettledResult<A>, PromiseSettledResult<B>]> => {
      let both: Promise<[PromiseSettledResult<A>, PromiseSettledResult<B>]>
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM advertiser_orgs WHERE id = ${id} FOR UPDATE`
        const a = first()
        a.catch(() => undefined)
        await wait(500)
        both = Promise.allSettled([a, second()])
        await wait(500)
      }, { timeout: 15_000 })
      return both!
    }
    const suspend = async (id: number, name: string) => {
      const { suspendOrg } = await import("./account-controls")
      return suspendOrg(id, { kind: "suspend", reason: "Private: staff only", publicMessage: "You broke our rules.", confirm: name }, actor)
    }
    const newOwner = async (userId: string) => {
      const org = await prisma.advertiserOrg.create({ data: { name: userId, members: { create: { clerk_user_id: userId, is_owner: true } } } })
      orgIds.push(org.id)
      return org.id
    }
    /** 409 when it was waiting for the lock. 404 when it only started reading afterwards, as with one connection. */
    const expectGone = (placed: PromiseSettledResult<unknown>) => {
      expect(placed.status).toBe("rejected")
      expect([404, 409]).toContain((placed as PromiseRejectedResult).reason.status)
    }
    const activeOn = (id: number) => prisma.accountRestriction.count({ where: { subject_type: "org", subject_id: String(id), lifted_at: null } })
    const where = async (userId: string) => (await prisma.advertiserMember.findUnique({ where: { clerk_user_id: userId } }))?.org_id ?? null

    it.each(["suspension", "deletion"])("the organization's deletion, %s first", async (first) => {
      const userId = `${tag}-race-delete-${first}`
      const id = await newOwner(userId)
      as("customer", userId)
      const route = await import("@/app/v1/customer/org/delete-organization/route")
      if (first === "suspension") {
        const [placed, deleted] = await inOrder(id, () => suspend(id, userId), () => route.POST())
        expect([placed.status, deleted.status === "fulfilled" && deleted.value.status]).toEqual(["fulfilled", 200])
        const next = (await where(userId))!
        orgIds.push(next)
        expect([next === id, await activeOn(next)]).toEqual([false, 1])
      } else {
        const [deleted, placed] = await inOrder(id, () => route.POST(), () => suspend(id, userId))
        expect(deleted.status === "fulfilled" && deleted.value.status).toBe(200)
        expectGone(placed)
        expect(await activeOn(id)).toBe(0)
      }
    })

    it.each(["suspension", "joining"])("its owner joining another one, %s first", async (first) => {
      const userId = `${tag}-race-join-${first}`
      const id = await newOwner(userId)
      as("customer", userId)
      const token = await invite({ email: `${userId}@example.test` })
      const join = () => accept(token, { leaveSoleOrg: true })
      if (first === "suspension") {
        const [placed, joined] = await inOrder(id, () => suspend(id, userId), join)
        expect([placed.status, joined.status === "fulfilled" && joined.value.status]).toEqual(["fulfilled", 403])
        expect(await where(userId)).toBe(id)
      } else {
        const [joined, placed] = await inOrder(id, join, () => suspend(id, userId))
        expect(joined.status === "fulfilled" && joined.value.status).toBe(200)
        expectGone(placed)
        expect(await activeOn(id)).toBe(0)
      }
    })

    it.each(["suspension", "joining"])("someone joining it, %s first", async (first) => {
      const userId = `${tag}-race-new-${first}`
      const id = await newOwner(`${userId}-owner`)
      as("customer", userId)
      const token = await invite({ email: `${userId}@example.test`, org_id: id, role_id: null })
      if (first === "suspension") {
        const [, joined] = await inOrder(id, () => suspend(id, `${userId}-owner`), () => accept(token))
        expect(joined.status === "fulfilled" && joined.value.status).toBe(409)
        expect(await where(userId)).toBeNull()
      } else {
        const [joined, placed] = await inOrder(id, () => accept(token), () => suspend(id, `${userId}-owner`))
        expect([joined.status === "fulfilled" && joined.value.status, placed.status]).toEqual([200, "fulfilled"])
        expect(await where(userId)).toBe(id)
      }
    })

    it("two people swapping organizations don't wait for each other forever", async () => {
      const [a, b] = [`${tag}-swap-a`, `${tag}-swap-b`]
      const [orgA, orgB] = [await newOwner(a), await newOwner(b)]
      const [toB, toA] = [await invite({ email: `${a}@example.test`, org_id: orgB, role_id: null }), await invite({ email: `${b}@example.test`, org_id: orgA, role_id: null })]
      const { getCustomerEmail } = await import("@/lib/customer/customer-clerk")
      const go = async (userId: string, token: string) => {
        as("customer", userId)
        const answer = accept(token, { leaveSoleOrg: true })
        // The stand-in sign-in is shared, so the next person waits until this one's has been read.
        await vi.waitFor(() => expect(getCustomerEmail).toHaveBeenCalledWith(userId), { timeout: 10_000 })
        return { answer }
      }
      // Both are held back until both are waiting, so they really cross.
      const answers = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM advertiser_orgs WHERE id IN (${orgA}, ${orgB}) ORDER BY id FOR UPDATE`
        const first = await go(a, toB)
        as("customer", b)
        const second = accept(toA, { leaveSoleOrg: true })
        await wait(800)
        return { first: first.answer, second }
      }, { timeout: 20_000 })
      const statuses = [(await answers.first).status, (await answers.second).status]
      // Whoever is second finds that their invitation went with the organization, or that they aren't alone in theirs.
      expect(statuses.filter((s) => ![200, 404, 409].includes(s))).toEqual([])
      expect(statuses).toContain(200)
    })
  })

  it("deleting your own account works even if the only other owner is banned", async () => {
    const [a, b] = [`${tag}-leaving`, `${tag}-banned-owner`]
    const org = await prisma.advertiserOrg.create({ data: { name: `${tag} two owners`, members: { create: [a, b].map((clerk_user_id) => ({ clerk_user_id, is_owner: true })) } } })
    orgIds.push(org.id)
    await restrict("customer", b)
    await restrict("customer", a, { kind: "suspend", ends_at: new Date(Date.now() + 86_400_000) })
    as("customer", a)
    const { DELETE } = await import("@/app/v1/customer/privacy/account/route")
    expect((await DELETE(post())).status).toBe(200)
    expect((await prisma.advertiserMember.findUniqueOrThrow({ where: { clerk_user_id: a } })).removed_at).not.toBeNull()
  })

  it("the owner can't leave a suspended organization, and a member can, and join another", async () => {
    const worker = `${tag}-worker`
    await prisma.advertiserMember.create({ data: { org_id: orgId, clerk_user_id: worker } })
    await restrict("org", String(orgId))
    const { POST } = await import("@/app/v1/customer/org/leave/route")
    as("customer", owner)
    expect((await POST()).status).toBe(409)
    as("customer", worker)
    expect((await POST()).status).toBe(200)
    expect((await accept(await invite({ email: `${worker}@example.test` }))).status).toBe(200)
    expect((await prisma.advertiserMember.findUniqueOrThrow({ where: { clerk_user_id: worker } })).org_id).toBe(otherOrgId)
  })

  it("deleting a suspended organization doesn't give its owner an unrestricted one", async () => {
    const userId = `${tag}-deleter`
    const gone = await prisma.advertiserOrg.create({ data: { name: `${tag} gone`, members: { create: { clerk_user_id: userId, is_owner: true } } } })
    await restrict("org", String(gone.id))
    as("customer", userId)
    const route = await import("@/app/v1/customer/org/delete-organization/route")
    expect((await route.POST()).status).toBe(200)
    await expectRestricted(await (await import("@/app/v1/customer/campaigns/route")).POST(post({ name: "New" })), "org")
    const member = await prisma.advertiserMember.findUniqueOrThrow({ where: { clerk_user_id: userId } })
    expect(member).toMatchObject({ is_owner: true })
    expect(member.org_id).not.toBe(gone.id)
    // They can still delete their account.
    expect(await (await import("@/app/v1/customer/org/deletion-status/route")).GET().then((r) => r.json())).toMatchObject({ canDeleteAccount: true })
    orgIds.push(member.org_id)
  })
})
