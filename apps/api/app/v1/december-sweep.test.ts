import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"

/** Regression tests for the December 2026 bug sweep whose routes had no test of their own. */

const databaseUrl = testDatabaseUrl()
const tag = `sweep-${Date.now()}`
const me = { userId: "", orgId: 0, isOwner: true, permissions: new Set<string>() }
const driver = `${tag}-driver`

const { notifyDriver, destroyDriverDocument } = vi.hoisted(() => ({
  notifyDriver: vi.fn(async () => undefined),
  destroyDriverDocument: vi.fn(async () => undefined),
}))
/** Runs in the middle of a document upload: the gap a submit can land in. */
let duringUpload: () => Promise<unknown> = async () => undefined

vi.mock("@/lib/api-utils", async () => ({
  ...(await vi.importActual<typeof import("@/lib/api-utils")>("@/lib/api-utils")),
  requireCustomerAccess: vi.fn(async () => ({ access: { ...me } })),
  requireCustomerPermissionAccess: vi.fn(async () => ({ access: { ...me } })),
  requireCustomerIdentityAccess: vi.fn(async () => ({ access: { userId: me.userId } })),
  requireDriverAccess: vi.fn(async () => ({ access: { userId: driver } })),
  requireOpsPermissionAccess: vi.fn(async () => ({ access: { userId: "ops", email: "ops@x.co" } })),
}))
vi.mock("@/lib/audit", () => ({
  auditFromCustomerUser: vi.fn(async () => undefined),
  auditFromDriverUser: vi.fn(async () => undefined),
  auditFromOpsUser: vi.fn(async () => undefined),
  auditPublic: vi.fn(async () => undefined),
}))
vi.mock("@/lib/realtime", () => ({ publishLive: vi.fn(async () => undefined), liveChannel: { ops: "ops", user: (id: string) => id, org: (id: number) => `${id}` } }))
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: vi.fn(async () => null), underRecipientEmailCap: vi.fn(async () => true) }))
vi.mock("@/lib/push/ops-alerts", () => ({ notifyOpsStaffAlert: vi.fn(async () => undefined) }))
vi.mock("@/lib/privacy/recent-verification", () => ({ requireRecentVerification: vi.fn(async () => null) }))
vi.mock("@/lib/privacy/notify", () => ({ notifyPrivacyActivity: vi.fn(async () => undefined) }))
vi.mock("@/lib/advertiser/advertiser-notify", () => ({ notifyCustomerUsers: vi.fn(async () => undefined) }))
vi.mock("@/lib/driver/notify-driver", () => ({ notifyDriver }))
vi.mock("@/lib/driver/driver-document-storage", async () => ({
  ...(await vi.importActual<typeof import("@/lib/driver/driver-document-storage")>("@/lib/driver/driver-document-storage")),
  uploadDriverDocument: vi.fn(async (_file: File, publicId: string) => {
    await duringUpload()
    return { publicId, contentType: "image/png", sizeBytes: 3 }
  }),
  destroyDriverDocument,
}))
vi.mock("@/lib/safety/incident-photo-storage", async () => ({
  ...(await vi.importActual<typeof import("@/lib/safety/incident-photo-storage")>("@/lib/safety/incident-photo-storage")),
  uploadIncidentPhoto: vi.fn(async (_file: File, publicId: string) => ({ publicId, contentType: "image/png", sizeBytes: 3 })),
  destroyIncidentPhoto: vi.fn(async () => undefined),
}))
vi.mock("@/lib/customer/customer-clerk", () => ({
  getCustomerEmail: vi.fn(async (id: string) => `${id}@example.com`),
  getCustomerName: vi.fn(async () => "Test User"),
  customerClerkClient: {
    users: { getUserList: vi.fn(async () => ({ data: [] })), getUser: vi.fn(async () => null), deleteUser: vi.fn(async () => undefined) },
  },
}))
vi.mock("@clerk/backend", async () => ({
  ...(await vi.importActual<typeof import("@clerk/backend")>("@clerk/backend")),
  verifyToken: vi.fn(async (token: string) => ({ sub: token })),
}))

const req = (body?: unknown, method = "POST") =>
  new Request("http://localhost/x", {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${me.userId}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
const at = <T extends Record<string, string>>(params: T) => ({ params: Promise.resolve(params) })

describe.skipIf(!databaseUrl)("December sweep", { timeout: 60_000 }, () => {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
  let orgId = 0
  let n = 0
  const member = (over: object = {}) =>
    prisma.advertiserMember.create({ data: { org_id: orgId, clerk_user_id: `${tag}-m${++n}`, is_owner: false, ...over } })

  beforeAll(async () => {
    // Loaded once here, so the first test isn't charged for it.
    await import("@/lib/advertiser/advertiser-org")
  }, 60_000)

  beforeEach(async () => {
    vi.clearAllMocks()
    duringUpload = async () => undefined
    orgId = (await prisma.advertiserOrg.create({ data: { name: tag } })).id
    Object.assign(me, { userId: `${tag}-m${n + 1}`, orgId, isOwner: true })
    await member({ is_owner: true })
  })

  afterAll(async () => {
    const orgs = { org: { name: tag } }
    await prisma.accountRestriction.deleteMany({ where: { reason: tag } })
    await prisma.supportCase.deleteMany({ where: orgs })
    await prisma.campaign.deleteMany({ where: orgs })
    await prisma.mediaAsset.deleteMany({ where: orgs })
    await prisma.billingDocument.deleteMany({ where: orgs })
    await prisma.advertiserAdminRequest.deleteMany({ where: { clerk_user_id: { startsWith: tag } } })
    await prisma.advertiserInvitation.deleteMany({ where: orgs })
    await prisma.advertiserMember.deleteMany({ where: { clerk_user_id: { startsWith: tag } } })
    await prisma.advertiserOrg.deleteMany({ where: { name: tag } })
    await prisma.driverProfile.deleteMany({ where: { clerk_user_id: driver } })
    await prisma.safetyIncident.deleteMany({ where: { driver_clerk_user_id: driver } })
    await prisma.waitlistEntry.deleteMany({ where: { email: { startsWith: tag } } })
    await prisma.$disconnect()
  })

  it("two owners leaving at once can't leave the org without one", async () => {
    const { keepingAnOwner } = await import("@/lib/advertiser/advertiser-org")
    const first = await prisma.advertiserMember.findUniqueOrThrow({ where: { clerk_user_id: me.userId } })
    const second = await member({ is_owner: true })
    const leave = (id: number) =>
      keepingAnOwner(orgId, id, (tx) => tx.advertiserMember.update({ where: { id }, data: { removed_at: new Date(), is_owner: false } }))
    const results = await Promise.all([leave(first.id), leave(second.id)])
    expect(results.filter(Boolean)).toHaveLength(1)
    expect(await prisma.advertiserMember.count({ where: { org_id: orgId, is_owner: true, removed_at: null } })).toBe(1)
  })

  it("ownership handed to two people at once lands with one", async () => {
    const { POST } = await import("./customer/org/transfer-ownership/route")
    const [a, b] = [await member(), await member()]
    const answers = await Promise.all([POST(req({ memberId: a.id })), POST(req({ memberId: b.id }))])
    expect(answers.map((r) => r.status).sort()).toEqual([200, 403])
    expect(await prisma.advertiserMember.count({ where: { org_id: orgId, is_owner: true, removed_at: null } })).toBe(1)
  })

  it("a banned member can't be made the owner, and the caller isn't told about the ban", async () => {
    const transfer = await import("./customer/org/transfer-ownership/route")
    const team = await import("./customer/org/members/[id]/route")
    const next = await member()
    const ban = await prisma.accountRestriction.create({
      data: { subject_type: "customer", subject_id: next.clerk_user_id, kind: "ban", reason: tag, created_by_clerk_id: "x", created_by_email: "x" },
    })
    const answers = [
      await transfer.POST(req({ memberId: next.id })),
      await team.PATCH(req({ isOwner: true }, "PATCH"), at({ id: String(next.id) })),
    ]
    for (const res of answers) {
      expect([res.status, await res.json()]).toEqual([409, { error: "This person can't be an owner right now." }])
    }
    const owners = { where: { org_id: orgId, is_owner: true, removed_at: null }, select: { clerk_user_id: true } }
    expect(await prisma.advertiserMember.findMany(owners)).toEqual([{ clerk_user_id: me.userId }])
    await prisma.accountRestriction.delete({ where: { id: ban.id } })
    expect((await team.PATCH(req({ isOwner: true }, "PATCH"), at({ id: String(next.id) }))).status).toBe(200)
  })

  it("an org with a checkout still open can't be deleted", async () => {
    const { getOrgDeletionBlockers } = await import("@/lib/advertiser/advertiser-org")
    expect((await getOrgDeletionBlockers(orgId)).blocked).toBe(false)
    const payment = await prisma.payment.create({
      data: { org_id: orgId, reference: `adm-pay-${tag}-open`, amount_kes: 100, created_by: me.userId },
    })
    expect((await getOrgDeletionBlockers(orgId)).blocked).toBe(true)
    await prisma.payment.delete({ where: { id: payment.id } })
  })

  it("a member being made owner can't leave on what was true a moment ago", async () => {
    const { keepingAnOwner } = await import("@/lib/advertiser/advertiser-org")
    const { POST } = await import("./customer/org/transfer-ownership/route")
    const next = await member()
    const [transfer] = await Promise.all([
      POST(req({ memberId: next.id })),
      keepingAnOwner(orgId, next.id, (tx) => tx.advertiserMember.update({ where: { id: next.id }, data: { removed_at: new Date(), is_owner: false } })),
    ])
    expect([200, 404]).toContain(transfer.status)
    expect(await prisma.advertiserMember.count({ where: { org_id: orgId, is_owner: true, removed_at: null } })).toBe(1)
  })

  it("an admin request from someone who left can be denied but not approved", async () => {
    const { POST } = await import("./customer/org/admin-requests/[id]/route")
    const left = await member({ removed_at: new Date() })
    const request = await prisma.advertiserAdminRequest.create({ data: { org_id: orgId, clerk_user_id: left.clerk_user_id, reason: "please" } })
    const answer = (body: object) => POST(req(body), at({ id: String(request.id) }))
    expect((await answer({ decision: "approve" })).status).toBe(409)
    expect((await answer({ decision: "deny", note: "They left" })).status).toBe(200)
    expect((await answer({ decision: "deny", note: "Again" })).status).toBe(409)
  })

  it("a sole owner deletes their account with an empty workspace, not with one in use", async () => {
    const { DELETE } = await import("./customer/privacy/account/route")
    const campaign = await prisma.campaign.create({ data: { org_id: orgId, clerk_user_id: me.userId, name: tag, format: "taxi_top" } })
    expect((await DELETE(req(undefined, "DELETE"))).status).toBe(409)
    await prisma.campaign.delete({ where: { id: campaign.id } })
    expect((await DELETE(req(undefined, "DELETE"))).status).toBe(200)
    expect(await prisma.advertiserMember.findUnique({ where: { clerk_user_id: me.userId } })).toBeNull()
    expect(await prisma.advertiserOrg.findUnique({ where: { id: orgId } })).toBeNull()
  })

  it("artwork can't change once the campaign is submitted, and a stripped campaign isn't ready", async () => {
    const { isReadyToSubmit, whileEditable } = await import("@/lib/campaigns/campaign-store")
    const campaign = await prisma.campaign.create({
      data: {
        org_id: orgId, clerk_user_id: me.userId, name: tag, format: "taxi_top", market: "Karen", budget_kes: 1000,
        starts_on: new Date("2027-01-01"), ends_on: new Date("2027-01-02"),
      },
    })
    const asset = await prisma.mediaAsset.create({
      data: {
        org_id: orgId, name: tag, resource_type: "image", cloudinary_public_id: `${tag}-${n}`, content_type: "image/png",
        size_bytes: 1, width: 960, height: 320, created_by_clerk_user_id: me.userId,
      },
    })
    const creative = await prisma.campaignCreative.create({ data: { campaign_id: campaign.id, media_asset_id: asset.id } })
    const ready = () => prisma.$transaction((tx) => isReadyToSubmit(tx, campaign))
    const strip = () => whileEditable(campaign.id, (tx) => tx.campaignCreative.deleteMany({ where: { id: creative.id } }))

    expect(await ready()).toBe(true)
    await prisma.campaign.update({ where: { id: campaign.id }, data: { status: "submitted" } })
    expect(await strip()).toBeNull()
    await prisma.campaign.update({ where: { id: campaign.id }, data: { status: "draft" } })
    expect(await strip()).toEqual({ count: 1 })
    expect(await ready()).toBe(false)
  })

  it("the export keeps billing details, and unsent voided documents, from people who can't open Billing", async () => {
    const { buildCustomerSection } = await import("@/lib/privacy/data-export")
    const { listCustomerBillingDocuments } = await import("@/lib/billing/documents")
    const { customerClerkClient } = await import("@/lib/customer/customer-clerk")
    await prisma.advertiserOrg.update({ where: { id: orgId }, data: { billing_email: "money@x.co", tax_pin: "P000111222Z" } })
    const text = async (canReadBilling: boolean) =>
      JSON.stringify(await buildCustomerSection("organization", { userId: me.userId, orgId, isOwner: false, canManageOrg: false, canReadBilling, clerk: customerClerkClient }))
    expect(await text(true)).toContain("P000111222Z")
    expect(await text(false)).not.toMatch(/P000111222Z|money@x\.co/)

    const doc = {
      org_id: orgId, kind: "invoice", customer: { name: tag, email: "", phone: "", address: "", taxPin: "", contactName: "" }, issue_date: new Date("2026-12-01"), due_date: new Date("2026-12-15"), lines: [],
      subtotal_kes: 1, discount_kes: 0, tax_kes: 0, total_kes: 1, status: "void", created_by: tag,
    }
    await prisma.billingDocument.create({ data: { ...doc, number: `${tag}-a` } })
    await prisma.billingDocument.create({ data: { ...doc, number: `${tag}-b`, sent_at: new Date() } })
    expect((await listCustomerBillingDocuments(orgId)).map((d) => d.number)).toEqual([`${tag}-b`])
  })

  it("a teammate sees the org's cases, and a reply reopens a pending one", async () => {
    const supportCase = await prisma.supportCase.create({
      data: { org_id: orgId, contact_name: "A", contact_email: "a@x.co", access_token_hash: `${tag}-${n}`, subject: "Help", status: "pending", channel: "customer-web", category: "billing" },
    })
    const { GET } = await import("./public/support/route")
    const list = (await (await GET(req(undefined, "GET"))).json()) as { items: { id: number }[] }
    expect(list.items.map((c) => c.id)).toEqual([supportCase.id])

    const { POST } = await import("./public/support/[id]/messages/route")
    expect((await POST(req({ body: "Any news?" }), at({ id: String(supportCase.id) }))).status).toBeLessThan(300)
    expect((await prisma.supportCase.findUniqueOrThrow({ where: { id: supportCase.id } })).status).toBe("open")
  })

  it("a driver document that finishes uploading after the submit is refused and removed", async () => {
    const { POST } = await import("./driver/documents/route")
    const upload = () => {
      const form = new FormData()
      form.set("file", new File(["png"], "id.png", { type: "image/png" }))
      form.set("type", "national_id")
      return POST(new Request("http://localhost/x", { method: "POST", body: form }))
    }
    expect((await upload()).status).toBe(201)
    // A second one replaces it.
    expect((await upload()).status).toBe(201)
    expect(destroyDriverDocument).toHaveBeenCalledTimes(1)

    const where = { clerk_user_id: driver }
    duringUpload = () => prisma.driverProfile.update({ where, data: { status: "submitted" } })
    expect((await upload()).status).toBe(409)
    expect(destroyDriverDocument).toHaveBeenCalledTimes(2)
    const profile = await prisma.driverProfile.findUniqueOrThrow({ where, include: { documents: true } })
    expect(profile.documents).toHaveLength(1)
  })

  it("the driver hears about an SOS message, but not an internal note, and keeps their photos on cancel", async () => {
    const incident = await prisma.safetyIncident.create({ data: { driver_clerk_user_id: driver, type: "accident" } })
    const id = String(incident.id)
    const { POST } = await import("./safety-incidents/[id]/messages/route")
    await POST(req({ body: "secret", internal_note: true }), at({ id }))
    expect(notifyDriver).not.toHaveBeenCalled()
    await POST(req({ body: "Help is on the way" }), at({ id }))
    expect(notifyDriver).toHaveBeenCalledWith(driver, expect.objectContaining({ type: "sos_message", href: `/sos/${id}` }))
    expect(JSON.stringify(notifyDriver.mock.calls)).not.toContain("Help is on the way")

    await prisma.safetyIncidentPhoto.create({ data: { incident_id: incident.id, cloudinary_public_id: `${tag}-photo`, content_type: "image/png", size_bytes: 1 } })
    const { PATCH } = await import("./driver/sos/[id]/route")
    const res = await PATCH(req({ status: "cancelled" }, "PATCH"), at({ id }))
    expect(res.status).toBe(200)
    expect(((await res.json()) as { photos: unknown[] }).photos).toHaveLength(1)
  })

  it("SOS photos sent together can't pass the limit, and ops hears about each as an update, not a new alert", async () => {
    const { publishLive } = await import("@/lib/realtime")
    const incident = await prisma.safetyIncident.create({ data: { driver_clerk_user_id: driver, type: "accident" } })
    await prisma.safetyIncidentPhoto.createMany({
      data: [1, 2, 3].map((i) => ({ incident_id: incident.id, cloudinary_public_id: `${tag}-many-${i}`, content_type: "image/png", size_bytes: 1 })),
    })
    const { POST } = await import("./driver/sos/[id]/photos/route")
    const send = () => {
      const body = new FormData()
      body.set("file", new File(["abc"], "a.png", { type: "image/png" }))
      return POST(new Request("http://localhost/x", { method: "POST", body }), at({ id: String(incident.id) }))
    }
    const statuses = (await Promise.all([send(), send()])).map((r) => r.status).sort()
    expect(statuses).toEqual([201, 400])
    expect(await prisma.safetyIncidentPhoto.count({ where: { incident_id: incident.id } })).toBe(4)
    expect(publishLive).toHaveBeenCalledExactlyOnceWith(["ops"], { topic: "sos", id: incident.id, type: "photo" })
  })

  it("a closed SOS can't be opened again", async () => {
    const incident = await prisma.safetyIncident.create({ data: { driver_clerk_user_id: driver, type: "accident", status: "resolved" } })
    const { PATCH } = await import("./safety-incidents/[id]/route")
    expect((await PATCH(req({ status: "acknowledged" }, "PATCH"), at({ id: String(incident.id) }))).status).toBe(409)
  })

  it("ops can't overwrite a driver's cancel that lands while they are saving", async () => {
    const incident = await prisma.safetyIncident.create({ data: { driver_clerk_user_id: driver, type: "accident" } })
    const { PATCH } = await import("./safety-incidents/[id]/route")
    let saving: Promise<Response> | undefined
    await prisma.$transaction(
      async (tx) => {
        await tx.safetyIncident.update({ where: { id: incident.id }, data: { status: "cancelled" } })
        // Not committed yet: ops still reads "new", and its write then waits for this one.
        saving = PATCH(req({ status: "acknowledged" }, "PATCH"), at({ id: String(incident.id) }))
        await new Promise((resolve) => setTimeout(resolve, 3000))
      },
      { maxWait: 10_000, timeout: 20_000 },
    )
    expect((await saving!).status).toBe(409)
    expect((await prisma.safetyIncident.findUniqueOrThrow({ where: { id: incident.id } })).status).toBe("cancelled")
  })

  it("an invitation revoked, or taken, while it is being accepted is refused", async () => {
    const { hashAdvertiserInviteToken } = await import("@/lib/advertiser/advertiser-invite-token")
    const invite = (token: string, email: string) =>
      prisma.advertiserInvitation.create({
        data: {
          org_id: orgId, email, token_hash: hashAdvertiserInviteToken(token),
          expires_at: new Date(Date.now() + 86_400_000), invited_by_clerk_user_id: me.userId,
        },
      })
    const { POST } = await import("./customer/org/invitations/accept/[token]/route")

    // A double tap: one joins, the other hears it's taken. Neither may fail with a server error.
    const twice = `${tag}-twice`
    await invite(`${tag}-t1`, `${twice}@example.com`)
    Object.assign(me, { userId: twice })
    const statuses = (await Promise.all([1, 2].map(() => POST(req(), at({ token: `${tag}-t1` }))))).map((r) => r.status).sort()
    expect(statuses).toEqual([200, 409])

    // Revoked after the route read it: the email lookup is the gap.
    const late = `${tag}-late`
    const row = await invite(`${tag}-t2`, `${late}@example.com`)
    Object.assign(me, { userId: late })
    const { getCustomerEmail } = await import("@/lib/customer/customer-clerk")
    vi.mocked(getCustomerEmail).mockImplementationOnce(async () => {
      await prisma.advertiserInvitation.update({ where: { id: row.id }, data: { revoked_at: new Date() } })
      return `${late}@example.com`
    })
    expect((await POST(req(), at({ token: `${tag}-t2` }))).status).toBe(409)
    expect(await prisma.advertiserMember.findUnique({ where: { clerk_user_id: late } })).toBeNull()

    // Both again for someone giving up their own workspace to join: it goes only if they get in.
    const solo = async (who: string) => {
      const org = await prisma.advertiserOrg.create({ data: { name: `${tag} solo ${who}` } })
      await prisma.advertiserMember.create({ data: { org_id: org.id, clerk_user_id: who, is_owner: true } })
      Object.assign(me, { userId: who })
      return org.id
    }
    const keeper = `${tag}-keeper`
    const kept = await solo(keeper)
    const third = await invite(`${tag}-t3`, `${keeper}@example.com`)
    vi.mocked(getCustomerEmail).mockImplementationOnce(async () => {
      await prisma.advertiserInvitation.update({ where: { id: third.id }, data: { revoked_at: new Date() } })
      return `${keeper}@example.com`
    })
    expect((await POST(req({ leaveSoleOrg: true }), at({ token: `${tag}-t3` }))).status).toBe(409)
    expect((await prisma.advertiserMember.findUnique({ where: { clerk_user_id: keeper } }))?.org_id).toBe(kept)
    expect((await prisma.advertiserOrg.findUnique({ where: { id: kept } }))?.deleted_at).toBeNull()

    const mover = `${tag}-mover`
    const left = await solo(mover)
    await invite(`${tag}-t4`, `${mover}@example.com`)
    const taps = await Promise.all([1, 2].map(() => POST(req({ leaveSoleOrg: true }), at({ token: `${tag}-t4` }))))
    expect(taps.map((r) => r.status).sort()).toEqual([200, 409])
    expect((await prisma.advertiserMember.findUnique({ where: { clerk_user_id: mover } }))?.org_id).toBe(orgId)
    expect(await prisma.advertiserOrg.findUnique({ where: { id: left } })).toBeNull()
  })

  it("support limits count a signed-in caller by account, and only a real token", async () => {
    const { verifyToken } = await import("@clerk/backend")
    const { verifiedCallerId } = await import("@/lib/support/support")
    expect(await verifiedCallerId(req())).toBe(me.userId)
    vi.mocked(verifyToken).mockRejectedValueOnce(new Error("bad")).mockRejectedValueOnce(new Error("bad"))
    expect(await verifiedCallerId(req())).toBeUndefined()
    expect(await verifiedCallerId(new Request("http://localhost/x"))).toBeUndefined()
  })

  it("adding a waitlist email that is there is refused, and a deleted one comes back", async () => {
    const { POST } = await import("./waitlist/route")
    const email = `${tag}-again@example.com`
    const first = await (await POST(req({ email }))).json()
    expect((await POST(req({ email }))).status).toBe(409)
    await prisma.waitlistEntry.update({ where: { id: first.id }, data: { deleted_at: new Date() } })
    const back = await POST(req({ email, name: "Back" }))
    expect(back.status).toBe(201)
    expect(await back.json()).toMatchObject({ id: first.id, name: "Back", deleted_at: null })
  })

  it("the public waitlist form never returns what someone else typed", async () => {
    const { POST } = await import("./public/waitlist/route")
    const email = `${tag}@example.com`
    await prisma.waitlistEntry.create({ data: { email, name: "Private Name" } })
    const res = await POST(req({ email }))
    expect(await res.json()).toEqual({ success: true })
  })
})
