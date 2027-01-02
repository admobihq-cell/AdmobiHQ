import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { MAX_CREATIVES_PER_CAMPAIGN, nairobiDay, toDayIso, type Daypart, type OpsBookingDto, type PublicBookingDto } from "@workspace/ops-contracts"

import { testDatabaseUrl } from "@/lib/test-database-url"

/*
 * The whole life of a campaign ops books for a caller, through the real routes and database. Only the
 * outside world is faked: sign-in, Paystack, Cloudinary, email and push.
 */

let customerId = ""
let customerEmail = ""
let customerOrgId = 0
const ops = { userId: "user_ops_test", email: "ops-test@admobi.test", role: "admin", permissions: new Set(["campaigns", "finances"]) }
vi.mock("@/lib/api-utils", async () => ({
  ...(await vi.importActual<typeof import("@/lib/api-utils")>("@/lib/api-utils")),
  requireOpsPermissionAccess: vi.fn(async () => ({ access: ops })),
  requireCustomerIdentityAccess: vi.fn(async () => ({ access: { userId: customerId } })),
  requireCustomerPermissionAccess: vi.fn(async () => ({ access: { userId: customerId, orgId: customerOrgId } })),
}))
vi.mock("@/lib/customer/customer-auth", async () => ({
  ...(await vi.importActual<typeof import("@/lib/customer/customer-auth")>("@/lib/customer/customer-auth")),
  getCustomerIdentity: async () => customerId || null,
}))
vi.mock("@/lib/customer/customer-clerk", () => ({
  getCustomerEmail: vi.fn(async () => customerEmail || null),
  getCustomerName: vi.fn(async () => "Test Person"),
  getCustomerCompanyName: vi.fn(async () => null),
  customerClerkClient: { users: { getUserList: vi.fn(async () => ({ data: [] })) } },
}))
const verifyTransaction = vi.fn()
const initializeTransaction = vi.fn()
vi.mock("@/lib/payments/paystack", async () => ({
  ...(await vi.importActual<typeof import("@/lib/payments/paystack")>("@/lib/payments/paystack")),
  verifyTransaction: (...a: unknown[]) => verifyTransaction(...a),
  initializeTransaction: (...a: unknown[]) => initializeTransaction(...a),
}))
const details = vi.fn()
const destroyed = vi.fn(async (_id: string) => true)
vi.mock("@/lib/storage/private-media", async () => ({
  ...(await vi.importActual<typeof import("@/lib/storage/private-media")>("@/lib/storage/private-media")),
  signPrivateUpload: () => ({ uploadUrl: "https://upload.test", fields: {} }),
  getPrivateAssetDetails: () => details(),
  destroyPrivateAsset: vi.fn(async () => undefined),
  destroyPrivateAssetConfirmed: (id: string) => destroyed(id),
}))
type Mail = { to: string; subject: string; props: Record<string, unknown> }
const mail: Mail[] = []
vi.mock("@/lib/email/render-template", () => ({ renderTemplate: async (_t: unknown, props: unknown) => JSON.stringify(props) }))
vi.mock("@/lib/email/send-email", () => ({
  sendEmail: vi.fn(async (to: string, subject: string, html: string) => (mail.push({ to, subject, props: JSON.parse(html) }), { success: true })),
  sendAdminEmail: vi.fn(async (subject: string, html: string) => (mail.push({ to: "ADMIN", subject, props: JSON.parse(html) }), { success: true })),
}))
vi.mock("@/lib/push/ops-alerts", () => ({ notifyOpsStaffAlert: vi.fn(async () => undefined) }))
vi.mock("@/lib/realtime", async () => ({
  ...(await vi.importActual<typeof import("@/lib/realtime")>("@/lib/realtime")),
  publishLive: vi.fn(async () => undefined),
}))
vi.mock("@/lib/audit", () => ({
  auditFromCustomerUser: vi.fn(async () => undefined),
  auditFromOpsUser: vi.fn(async () => undefined),
  auditPublic: vi.fn(async () => undefined),
  auditSystem: vi.fn(async () => undefined),
}))
const limited = vi.fn(async (): Promise<Response | null> => null)
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: () => limited() }))

import { GET as claimPreview, POST as claim } from "@/app/v1/customer/org/invitations/accept/[token]/route"
import { POST as customerCheckout } from "@/app/v1/customer/campaigns/[id]/checkout/route"
import { POST as customerSubmit } from "@/app/v1/customer/campaigns/[id]/submit/route"
import { GET as listBookings, POST as create } from "@/app/v1/ops/bookings/route"
import { GET as customers } from "@/app/v1/ops/bookings/customers/route"
import { GET as opsView, PATCH as update } from "@/app/v1/ops/bookings/[id]/route"
import { POST as cancel } from "@/app/v1/ops/bookings/[id]/cancel/route"
import { POST as opsArtwork } from "@/app/v1/ops/bookings/[id]/creatives/route"
import { POST as opsTicket } from "@/app/v1/ops/bookings/[id]/uploads/route"
import { POST as customerArtwork } from "@/app/v1/customer/campaigns/[id]/creatives/route"
import { POST as makeLink } from "@/app/v1/ops/bookings/[id]/link/route"
import { POST as recordPayment } from "@/app/v1/ops/bookings/[id]/payments/route"
import { POST as opsSubmit } from "@/app/v1/ops/bookings/[id]/submit/route"
import { GET as page } from "@/app/v1/public/bookings/[token]/route"
import { POST as account } from "@/app/v1/public/bookings/[token]/account/route"
import { POST as checkout } from "@/app/v1/public/bookings/[token]/checkout/route"
import { POST as addArtwork } from "@/app/v1/public/bookings/[token]/creatives/route"
import { DELETE as removeArtwork } from "@/app/v1/public/bookings/[token]/creatives/[creativeId]/route"
import { GET as paymentStatus } from "@/app/v1/public/bookings/[token]/payments/[reference]/route"
import { POST as send } from "@/app/v1/public/bookings/[token]/submit/route"
import { POST as ticket } from "@/app/v1/public/bookings/[token]/uploads/route"
import { runBookingReminders } from "@/lib/bookings/booking-reminders"
import { reviewCampaign } from "@/lib/campaigns/review-campaign"
import { settlePayment } from "@/lib/payments/settle-payment"
import { lockOrg } from "@/lib/payments/funding"
import { purgeBookingOrg, staleBookingOrgs } from "@/lib/privacy/purge"
import { createShareLink } from "@/lib/reports/share-links"
import { destroyPrivateAsset } from "@/lib/storage/private-media"
import { loadCells } from "@/lib/slots/slot-store"

const databaseUrl = testDatabaseUrl()
const MARKET = "Karen"
/** Two copies of this file can run at once against one database when each has its own time of day. */
const DAYPART = (process.env.BOOKING_TEST_DAYPART ?? "night") as Daypart
const DAY_MS = 86_400_000
const iso = (n: number) => nairobiDay(new Date(Date.now() + n * DAY_MS))
/** Each test gets its own day and its own names, so none waits for the last one to be cleaned up. */
let START = 420
/** One screen hour = 210 units a day; Karen at 15 s is KES 20.80 a play. */
const FULL_DAY_KES = 210 * 20.8

describe.skipIf(!databaseUrl)("campaigns ops books for a caller", { timeout: 120_000 }, () => {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
  const run = `bk${Date.now()}`
  let tag = run
  const email = (who = "amina") => `${who}-${tag}@example.test`
  let before: Awaited<ReturnType<typeof db.areaCapacity.findUnique>> = null
  let seq = 0

  const json = (body?: unknown, method = "POST") =>
    new Request("http://localhost/x", { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  /** The advertiser's route also takes forms, so it looks at the type. */
  const typed = (body: unknown) => new Request("http://localhost/x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  const idp = (id: number) => ({ params: Promise.resolve({ id: String(id) }) })
  const tok = (token: string) => ({ params: Promise.resolve({ token }) })
  const tokenOf = (url: string) => decodeURIComponent(url.split("/").pop()!)
  const row = (id: number) => db.campaign.findUniqueOrThrow({ where: { id } })
  const body = (over: Record<string, unknown> = {}, brief: Record<string, unknown> = {}) => ({
    company: `${tag} Java`,
    contactName: "Amina",
    email: email(),
    brief: {
      name: `${tag} launch`, market: MARKET, format: "taxi_top", dayparts: DAYPART, slot_seconds: 15,
      budget_kes: FULL_DAY_KES, starts_on: iso(START), ends_on: iso(START), ...brief,
    },
    ...over,
  })
  const book = async (over: Record<string, unknown> = {}, brief: Record<string, unknown> = {}) => {
    const res = await create(json(body(over, brief)))
    expect(res.status).toBe(201)
    const made = (await res.json()) as { id: number; url: string; emailed: boolean }
    return { ...made, token: tokenOf(made.url) }
  }
  const view = async (token: string) => (await (await page(json(undefined, "GET"), tok(token))).json()) as PublicBookingDto
  const opsBooking = async (id: number) => (await (await opsView(json(undefined, "GET"), idp(id))).json()) as OpsBookingDto
  const upload = async (token: string, contentType = "image/png") => {
    const res = await ticket(json({ contentType, sizeBytes: 1000 }), tok(token))
    if (!res.ok) return res
    const { uploadId, resourceType } = (await res.json()) as { uploadId: string; resourceType: string }
    return addArtwork(json({ uploadId, resourceType, filename: "ad.png", slot: "all" }), tok(token))
  }
  /** Opens checkout on the page and has Paystack say how it went. */
  const pay = async (token: string, over: { status?: string; amount?: number } = {}) => {
    const res = await checkout(json({}), tok(token))
    expect(res.status).toBe(200)
    const { reference, amountKes } = (await res.json()) as { reference: string; amountKes: number }
    paystackSays(reference, over.amount ?? amountKes, over.status)
    await settlePayment(reference)
    return reference
  }
  const paystackSays = (reference: string, amount: number, status = "success") =>
    verifyTransaction.mockResolvedValue({
      id: Date.now() + seq++, status, reference, amount: Math.round(amount * 100), currency: "KES", channel: "card", fees: 0,
      paid_at: new Date().toISOString(), gateway_response: status,
    })
  const bank = (id: number, amountKes: number, reference = `${tag}-${seq++}`) =>
    recordPayment(json({ amountKes, method: "bank", reference }), idp(id))
  const freeUnits = async () => {
    const [cell] = await loadCells(db, { markets: [MARKET], dayparts: [DAYPART], from: iso(START), to: iso(START) })
    return cell!.freeUnits
  }
  const lapse = (id: number, ago = 60_000) => db.campaign.update({ where: { id }, data: { ops_hold_until: new Date(Date.now() - ago) } })
  const mailTo = (to: string) => mail.filter((m) => m.to === to)
  const claimToken = () => {
    const url = mailTo(email()).map((m) => (m.props.cta as { href: string } | undefined)?.href).filter((h) => h?.includes("/invitations/")).pop()
    return tokenOf(url!)
  }
  const as = (who: string) => {
    customerId = `${tag}-${who}`
    customerEmail = email(who)
  }

  const wipe = async () => {
    const orgs = await db.advertiserOrg.findMany({
      where: { OR: [{ name: { startsWith: run } }, { members: { some: { clerk_user_id: { startsWith: run } } } }] },
      select: { id: true },
    })
    const org_id = { in: orgs.map((o) => o.id) }
    await db.accountRestriction.deleteMany({ where: { reason: run } })
    await db.invoice.deleteMany({ where: { org_id } })
    await db.payment.deleteMany({ where: { org_id } })
    await db.walletTransaction.deleteMany({ where: { org_id } })
    await db.customerNotification.deleteMany({ where: { clerk_user_id: { startsWith: run } } })
    await db.campaign.deleteMany({ where: { org_id } })
    await db.mediaAsset.deleteMany({ where: { org_id } })
    await db.advertiserInvitation.deleteMany({ where: { org_id } })
    await db.advertiserMember.deleteMany({ where: { org_id } })
    await db.advertiserOrg.deleteMany({ where: { id: org_id } })
    await db.lead.deleteMany({ where: { company_name: { startsWith: run } } })
  }

  beforeAll(async () => {
    before = await db.areaCapacity.findUnique({ where: { market_daypart: { market: MARKET, daypart: DAYPART } } })
    await db.areaCapacity.upsert({
      where: { market_daypart: { market: MARKET, daypart: DAYPART } },
      create: { market: MARKET, daypart: DAYPART, screen_hours: 1 },
      update: { screen_hours: 1 },
    })
  }, 60_000)

  beforeEach(() => {
    vi.clearAllMocks()
    START += 3
    tag = `${run}-${START}`
    mail.length = 0
    customerId = customerEmail = ""
    limited.mockResolvedValue(null)
    destroyed.mockResolvedValue(true)
    initializeTransaction.mockImplementation(async () => ({ authorizationUrl: "https://pay.test/x", accessCode: "x" }))
    details.mockResolvedValue({ format: "png", sizeBytes: 1000, width: 960, height: 320, durationSeconds: null })
  })

  afterAll(async () => {
    vi.unstubAllEnvs()
    await wipe()
    const where = { market_daypart: { market: MARKET, daypart: DAYPART } }
    if (before) await db.areaCapacity.update({ where, data: { screen_hours: before.screen_hours } })
    else await db.areaCapacity.deleteMany({ where: { market: MARKET, daypart: DAYPART } })
    await db.$disconnect()
  }, 60_000)

  it("goes from the call to an approved campaign in the customer's own account", async () => {
    const lead = await db.lead.create({ data: { company_name: tag, email: email(), audience: "campaign" } })
    const booking = await book({ leadId: lead.id })
    expect(booking.emailed).toBe(true)
    expect(mailTo(email())[0]!.props.url).toBe(booking.url)
    expect(await freeUnits()).toBe(0)
    expect(await view(booking.token)).toMatchObject({ stage: "awaiting_payment", canPay: true, canUpload: true, canSubmit: false, dueKes: FULL_DAY_KES })

    // Pays before sending artwork.
    const reference = await pay(booking.token)
    expect(initializeTransaction).toHaveBeenCalledWith(expect.objectContaining({ callbackUrl: booking.url, email: email() }))
    const status = await paymentStatus(json(undefined, "GET"), { params: Promise.resolve({ token: booking.token, reference }) })
    expect(await status.json()).toEqual({ status: "success", amountKes: FULL_DAY_KES, paidAt: expect.any(String), channel: expect.anything(), invoiceNumber: expect.any(String) })
    expect(await view(booking.token)).toMatchObject({ stage: "needs_artwork", dueKes: 0, canPay: false, canUpload: true, holdUntil: null })
    expect((await db.lead.findUniqueOrThrow({ where: { id: lead.id } })).status).toBe("won")

    // Sends it to review; ops approves.
    expect((await upload(booking.token)).status).toBe(201)
    expect(await view(booking.token)).toMatchObject({ canSubmit: true, missingArtwork: [] })
    expect((await send(json(), tok(booking.token))).status).toBe(200)
    expect(await row(booking.id)).toMatchObject({ status: "submitted" })
    expect((await reviewCampaign(ops as never, booking.id, { decision: "approved" })).ok).toBe(true)
    const decision = mailTo(email()).pop()!
    expect(String(decision.props.url)).toContain("/booking/")
    expect(await view(booking.token)).toMatchObject({ stage: "approved", canUpload: false, canPay: false, canSubmit: false })

    // Takes over the organization with the address it was booked under.
    as("amina")
    const token = claimToken()
    expect(await (await claimPreview(json(undefined, "GET"), tok(token))).json()).toMatchObject({ roleName: "Owner", inviterName: "Admobi", conflict: "none" })
    expect((await claim(json({}), tok(token))).status).toBe(200)
    const { org_id } = await row(booking.id)
    expect(await db.advertiserMember.findFirst({ where: { org_id: org_id! } })).toMatchObject({ clerk_user_id: customerId, is_owner: true })
    expect((await opsBooking(booking.id)).noAccount).toBe(false)
    expect((await view(booking.token)).canClaim).toBe(false)
  })

  it("goes straight to review when the artwork is there before the payment", async () => {
    const b = await book()
    expect((await upload(b.token)).status).toBe(201)
    await pay(b.token)
    expect(await row(b.id)).toMatchObject({ status: "submitted" })
    expect(mail.some((m) => m.subject.includes("send your artwork"))).toBe(false)
  })

  it("shows the link holder nothing private", async () => {
    const b = await book({ phone: "0712345678" })
    const text = JSON.stringify(await view(b.token))
    expect(text).not.toContain(email())
    expect(text).not.toContain("0712345678")
    expect(text).not.toContain(ops.email)
  })

  describe("a video longer than the seconds paid for", () => {
    const video = (durationSeconds: number) => details.mockResolvedValue({ format: "mp4", sizeBytes: 1000, width: 960, height: 320, durationSeconds })
    const QUARTER = FULL_DAY_KES / 4
    /** A 30 second video, on a booking ops then shortened to 10. */
    const shortened = async () => {
      const b = await book({}, { slot_seconds: 30, budget_kes: QUARTER })
      video(30)
      expect((await upload(b.token, "video/mp4")).status).toBe(201)
      expect((await update(json({ brief: { slot_seconds: 10 } }, "PATCH"), idp(b.id))).status).toBe(200)
      return b
    }

    it("keeps a paid booking out of review until the video is replaced, and says why", async () => {
      const b = await shortened()
      const needed = [expect.stringMatching(/shorter video.*30 seconds.*10/)]
      expect(await view(b.token)).toMatchObject({ canSubmit: false, missingArtwork: needed })
      await pay(b.token)
      expect(await row(b.id)).toMatchObject({ status: "changes_requested", funded_at: expect.any(Date), review_reason: expect.stringMatching(/paid for.*shorter video/) })
      expect(await view(b.token)).toMatchObject({ stage: "needs_artwork", dueKes: 0, canSubmit: false, missingArtwork: needed })
      expect(await opsBooking(b.id)).toMatchObject({ stage: "needs_artwork", funded: true, missingArtwork: needed })
      expect(String(mailTo(email()).find((m) => m.subject.includes("send your artwork"))!.props.body)).toMatch(/shorter video/)

      const byOps = await opsSubmit(json(), idp(b.id))
      expect(byOps.status).toBe(400)
      expect((await byOps.json()).error).toMatch(/30 seconds.*10.*longer ad length/)
      // The link can't change the ad length, so it isn't told to.
      const byLink = await send(json(), tok(b.token))
      expect(byLink.status).toBe(400)
      const { error } = await byLink.json()
      expect(error).toMatch(/30 seconds.*10.*shorter video.*contact us/)
      expect(error).not.toMatch(/longer ad length/)
      const again = await upload(b.token, "video/mp4")
      expect(again.status).toBe(400)
      expect((await again.json()).error).toMatch(/contact us/)

      const [file] = (await view(b.token)).files
      expect((await removeArtwork(json(undefined, "DELETE"), { params: Promise.resolve({ token: b.token, creativeId: String(file!.id) }) })).status).toBe(200)
      video(10)
      expect((await upload(b.token, "video/mp4")).status).toBe(201)
      expect((await send(json(), tok(b.token))).status).toBe(200)
      expect((await row(b.id)).status).toBe("submitted")
      expect(await db.payment.count({ where: { campaign_id: b.id } })).toBe(1)
    })

    it("shows what the reviewer asked for, also when a video is too long", async () => {
      const b = await book({}, { slot_seconds: 30, budget_kes: QUARTER })
      video(30)
      expect((await upload(b.token, "video/mp4")).status).toBe(201)
      await pay(b.token)
      expect((await row(b.id)).status).toBe("submitted")
      expect((await reviewCampaign(ops as never, b.id, { decision: "changes_requested", reason: "The logo is blurry." })).ok).toBe(true)
      expect((await update(json({ brief: { slot_seconds: 10 } }, "PATCH"), idp(b.id))).status).toBe(200)
      const shown = { stage: "changes_requested", reviewReason: "The logo is blurry.", missingArtwork: [expect.stringMatching(/shorter video/)] }
      expect(await view(b.token)).toMatchObject(shown)
      expect(await opsBooking(b.id)).toMatchObject(shown)
    })

    it("goes through once ops makes the ad longer again", async () => {
      const b = await shortened()
      await bank(b.id, QUARTER)
      expect((await row(b.id)).status).toBe("changes_requested")
      expect((await update(json({ brief: { slot_seconds: 30 } }, "PATCH"), idp(b.id))).status).toBe(200)
      expect((await opsSubmit(json(), idp(b.id))).status).toBe(200)
      expect((await row(b.id)).status).toBe("submitted")
    })

    it("is chased before the first day", async () => {
      const b = await shortened()
      await bank(b.id, QUARTER)
      await db.campaign.update({ where: { id: b.id }, data: { starts_on: new Date(`${iso(2)}T00:00:00Z`) } })
      mail.length = 0
      await runBookingReminders()
      expect(String(mailTo(email())[0]!.props.body)).toMatch(/shorter video/)
      expect(mailTo("ADMIN").some((m) => /shorter video/.test(String(m.props.body)))).toBe(true)
    })

    it("keeps an advertiser's money when the ad length changes during checkout, and the fix needs no second payment", async () => {
      vi.stubEnv("PAYSTACK_CALLBACK_URL", "https://app.test/wallet")
      as("amina")
      const org = await db.advertiserOrg.create({ data: { name: `${tag} Own`, members: { create: { clerk_user_id: customerId, is_owner: true } } } })
      customerOrgId = org.id
      const file = await db.mediaAsset.create({
        data: {
          org_id: org.id, name: "ad", cloudinary_public_id: `${tag}/ad`, resource_type: "video", content_type: "video/mp4", size_bytes: 1,
          width: 960, height: 320, duration_seconds: 60,
        },
      })
      const day = new Date(`${iso(START)}T00:00:00Z`)
      const { id } = await db.campaign.create({
        data: {
          org_id: org.id, clerk_user_id: customerId, name: `${tag} own`, market: MARKET, format: "taxi_top", dayparts: DAYPART, slot_seconds: 60,
          budget_kes: QUARTER, starts_on: day, ends_on: day, creatives: { create: { media_asset_id: file.id } },
        },
      })
      const opened = await customerCheckout(json(), idp(id))
      expect(opened.status).toBe(200)
      const { reference, amountKes } = (await opened.json()) as { reference: string; amountKes: number }
      await db.campaign.update({ where: { id }, data: { slot_seconds: 10 } })
      paystackSays(reference, amountKes)
      await settlePayment(reference)

      expect(await row(id)).toMatchObject({ status: "draft", funded_at: null })
      expect(await db.walletTransaction.aggregate({ where: { org_id: org.id }, _sum: { amount_kes: true } })).toMatchObject({ _sum: { amount_kes: expect.anything() } })
      expect(await db.customerNotification.count({ where: { clerk_user_id: customerId, type: "payment_not_applied" } })).toBe(1)
      const refused = await customerSubmit(json(), idp(id))
      expect(refused.status).toBe(400)
      expect((await refused.json()).error).toMatch(/60 seconds.*10/)

      await db.campaign.update({ where: { id }, data: { slot_seconds: 60 } })
      expect((await customerSubmit(json(), idp(id))).status).toBe(200)
      expect(await row(id)).toMatchObject({ status: "submitted", funded_at: expect.any(Date) })
      expect(await db.payment.count({ where: { campaign_id: id } })).toBe(1)
    })
  })

  it("doesn't tell a link holder about a suspension", async () => {
    const b = await book()
    expect((await upload(b.token)).status).toBe(201)
    await bank(b.id, FULL_DAY_KES)
    await db.campaign.update({ where: { id: b.id }, data: { status: "changes_requested" } })
    const { org_id } = await row(b.id)
    await db.accountRestriction.create({
      data: { subject_type: "org", subject_id: String(org_id), kind: "suspend", reason: run, created_by_clerk_id: "x", created_by_email: "x" },
    })
    const byLink = await send(json(), tok(b.token))
    expect(byLink.status).toBe(409)
    expect((await byLink.json()).error).toBe("We can't send this in right now. Please contact Admobi.")
    expect((await (await opsSubmit(json(), idp(b.id))).json()).error).toMatch(/suspended/)
  })

  const suspendOrgOf = async (id: number) => {
    const { org_id } = await row(id)
    return db.accountRestriction.create({
      data: { subject_type: "org", subject_id: String(org_id), kind: "suspend", reason: run, public_message: "Unpaid invoices", created_by_clerk_id: "x", created_by_email: "x" },
    })
  }

  it("can't be booked for an organization that is being suspended at that moment", async () => {
    const first = await book({}, { budget_kes: FULL_DAY_KES / 4 })
    const { org_id } = await row(first.id)
    let booking: Promise<Response> | undefined
    await db.$transaction(async (tx) => {
      await lockOrg(tx, org_id!)
      booking = create(json(body({ orgId: org_id, confirmed: true }, { budget_kes: FULL_DAY_KES / 4, name: `${tag} second` })))
      await new Promise((resolve) => setTimeout(resolve, 1500))
      await tx.accountRestriction.create({
        data: { subject_type: "org", subject_id: String(org_id), kind: "suspend", reason: run, created_by_clerk_id: "x", created_by_email: "x" },
      })
    }, { timeout: 20_000 })
    const res = await booking!
    expect([res.status, (await res.json()).error]).toEqual([409, expect.stringMatching(/suspended/)])
    expect(await db.campaign.count({ where: { org_id } })).toBe(1)
  })

  it("keeps its hold and its brief while the organization is suspended, and only the contact can change", async () => {
    const b = await book({}, { budget_kes: FULL_DAY_KES / 4 })
    await suspendOrgOf(b.id)
    const was = await row(b.id)
    for (const change of [{ holdDays: 7 }, { brief: { name: `${tag} other` } }]) {
      const res = await update(json(change, "PATCH"), idp(b.id))
      expect([res.status, (await res.json()).error]).toEqual([409, expect.stringMatching(/suspended/)])
    }
    expect(await row(b.id)).toMatchObject({ name: was.name, ops_hold_until: was.ops_hold_until })
    expect((await update(json({ contact: { contactName: "Otieno", email: email(), phone: "0712 345 678" } }, "PATCH"), idp(b.id))).status).toBe(200)
  })

  it("stays readable while the organization is suspended, and takes nothing in", async () => {
    const b = await book()
    expect((await upload(b.token)).status).toBe(201)
    const open = (await (await checkout(json({}), tok(b.token))).json()) as { reference: string }
    const held = await row(b.id)
    const [file] = (await db.campaignCreative.findMany({ where: { campaign_id: b.id } })) as { id: number }[]
    const suspension = await suspendOrgOf(b.id)
    const writes = [
      await checkout(json({}), tok(b.token)),
      await send(json(), tok(b.token)),
      await account(json(), tok(b.token)),
      await ticket(json({ contentType: "image/png", sizeBytes: 1000 }), tok(b.token)),
      await addArtwork(json({ uploadId: "x", resourceType: "image", filename: "ad.png", slot: "all" }), tok(b.token)),
      await removeArtwork(json(undefined, "DELETE"), { params: Promise.resolve({ token: b.token, creativeId: String(file!.id) }) }),
    ]
    for (const res of writes) {
      expect(res.status).toBe(409)
      expect(await res.json()).toEqual({ error: "We can't send this in right now. Please contact Admobi." })
    }
    // The payment page opened earlier still has its space, and the link still shows what happened to it.
    expect((await row(b.id)).ops_hold_until).toEqual(held.ops_hold_until)
    expect((await page(json(undefined, "GET"), tok(b.token))).status).toBe(200)
    expect((await paymentStatus(json(undefined, "GET"), { params: Promise.resolve({ token: b.token, reference: open.reference }) })).status).toBe(200)
    expect(await db.campaignCreative.count({ where: { campaign_id: b.id } })).toBe(1)
    await db.accountRestriction.update({ where: { id: suspension.id }, data: { ends_at: new Date(Date.now() - 1000) } })
    expect((await checkout(json({}), tok(b.token))).status).toBe(200)
  })

  it("hears that a payment arrived, and not why nothing started", async () => {
    const b = await book()
    const { reference, amountKes } = (await (await checkout(json({}), tok(b.token))).json()) as { reference: string; amountKes: number }
    paystackSays(reference, amountKes)
    await suspendOrgOf(b.id)
    mail.length = 0
    await settlePayment(reference)
    expect((await row(b.id)).status).toBe("draft")
    const notice = mailTo(email()).find((m) => m.subject.startsWith("We received your payment"))
    expect(notice?.props.body).toMatch(/will be in touch/)
    expect(JSON.stringify(mailTo(email()))).not.toMatch(/suspend|restrict|Unpaid invoices/i)
    // The receipt names the booking they paid for, and nothing talks about a balance they can't open.
    const receipt = mail.find((m) => m.subject.startsWith("Receipt:"))
    expect(receipt).toMatchObject({ subject: expect.stringContaining(`for ${tag} launch`), props: { campaignName: `${tag} launch`, booking: { id: b.id }, url: expect.stringContaining("/booking/") } })
    expect(mail.filter((m) => m.to !== "ADMIN").map((m) => JSON.stringify(m)).join()).not.toMatch(/balance|top-up/i)
    // That was a promise, so finance is asked to keep it, and told who and how.
    const finance = mailTo("ADMIN").find((m) => m.subject.startsWith("Payment from a restricted organization"))
    expect(finance?.props.body).toContain(`We told them someone from Admobi will be in touch, so please contact Amina: ${email()}.`)
  })

  it("has finance call the contact of a payment held back when there is no email on the booking", async () => {
    const b = await book()
    const { reference, amountKes } = (await (await checkout(json({}), tok(b.token))).json()) as { reference: string; amountKes: number }
    paystackSays(reference, amountKes)
    await suspendOrgOf(b.id)
    await db.campaign.update({ where: { id: b.id }, data: { contact_email: null, contact_phone: "0712 345 678" } })
    mail.length = 0
    await settlePayment(reference)
    const finance = mailTo("ADMIN").find((m) => m.subject.startsWith("Payment from a restricted organization"))
    expect(finance?.props.body).toContain("They haven't heard from us, so please contact Amina: 0712 345 678.")
  })

  it("isn't chased for payment or artwork while the organization is suspended, and is afterwards", async () => {
    const unpaid = await book({ holdDays: 1 })
    const suspension = await suspendOrgOf(unpaid.id)
    mail.length = 0
    await runBookingReminders()
    expect(mailTo(email())).toEqual([])
    await db.accountRestriction.delete({ where: { id: suspension.id } })
    await runBookingReminders()
    expect(mailTo(email())).toHaveLength(1)
  })

  describe("space", () => {
    it("is refused to a second booking while the first is held, and saves nothing", async () => {
      await book()
      const res = await create(json(body({ email: email("two"), company: `${tag} Two` })))
      expect(res.status).toBe(409)
      expect(await db.advertiserOrg.count({ where: { name: `${tag} Two` } })).toBe(0)
    })

    it("goes to one of two bookings made at the same moment", async () => {
      const results = await Promise.all([
        create(json(body({ email: email("a"), company: `${tag} A` }))),
        create(json(body({ email: email("b"), company: `${tag} B` }))),
      ])
      expect(results.map((r) => r.status).sort()).toEqual([201, 409])
    })

    it("is never held for less time because a checkout was opened or failed", async () => {
      const b = await book()
      const until = (await row(b.id)).ops_hold_until
      initializeTransaction.mockRejectedValueOnce(new Error("paystack down"))
      expect((await checkout(json({}), tok(b.token))).status).toBe(502)
      await pay(b.token, { status: "abandoned" })
      const after = await row(b.id)
      expect(after.ops_hold_until).toEqual(until)
      expect(await freeUnits()).toBe(0)
      // Closing the payment page is not worth an email.
      expect(mailTo(email()).filter((m) => m.subject.includes("didn't go through"))).toEqual([])
    })

    it("is freed when the hold ends, and a late payer can still have it if it is free", async () => {
      const b = await book()
      await lapse(b.id)
      expect(await freeUnits()).toBe(210)
      expect(await view(b.token)).toMatchObject({ stage: "hold_lapsed", canPay: true })
      await pay(b.token)
      expect((await row(b.id)).funded_at).not.toBeNull()
    })

    it("stops a late payer before they pay when someone else has it", async () => {
      const b = await book()
      await lapse(b.id)
      await book({ email: email("two"), company: `${tag} Two` })
      expect((await checkout(json({}), tok(b.token))).status).toBe(409)
      expect(initializeTransaction).not.toHaveBeenCalled()
    })

    it("keeps the money as credit and tells ops when the space went during the payment", async () => {
      const b = await book()
      const { reference, amountKes } = (await (await checkout(json({}), tok(b.token))).json()) as { reference: string; amountKes: number }
      await db.campaign.update({ where: { id: b.id }, data: { ops_hold_until: new Date(0), slots_held_until: new Date(0) } })
      await book({ email: email("two"), company: `${tag} Two` })
      paystackSays(reference, amountKes)
      await settlePayment(reference)
      const after = await row(b.id)
      expect(after).toMatchObject({ status: "draft", funded_at: null })
      expect(await db.walletTransaction.count({ where: { org_id: after.org_id! } })).toBe(1)
      expect(mailTo("ADMIN").some((m) => m.subject.startsWith("Payment not used"))).toBe(true)
    })

    it("changes with the booking or not at all", async () => {
      const b = await book()
      const tooBig = await update(json({ brief: { budget_kes: FULL_DAY_KES * 3 } }, "PATCH"), idp(b.id))
      expect(tooBig.status).toBe(409)
      expect(Number((await row(b.id)).budget_kes)).toBe(FULL_DAY_KES)
      expect((await update(json({ brief: { budget_kes: FULL_DAY_KES / 2 } }, "PATCH"), idp(b.id))).status).toBe(200)
      expect(await freeUnits()).toBe(105)
    })

    it("can be held again after it ended, and not past the first day", async () => {
      const b = await book()
      await lapse(b.id)
      expect((await update(json({ holdDays: 5 }, "PATCH"), idp(b.id))).status).toBe(200)
      expect((await opsBooking(b.id)).stage).toBe("awaiting_payment")
      await update(json({ brief: { starts_on: iso(1), ends_on: iso(1) } }, "PATCH"), idp(b.id))
      expect((await row(b.id)).ops_hold_until!.getTime()).toBeLessThanOrEqual(new Date(`${iso(1)}T00:00:00+03:00`).getTime())
    })
  })

  describe("money", () => {
    it("takes a second payment as credit, not as a second campaign", async () => {
      const b = await book()
      const first = (await (await checkout(json({}), tok(b.token))).json()) as { reference: string; amountKes: number }
      const { org_id } = await row(b.id)
      const second = `${tag}-second`
      await db.payment.create({ data: { org_id: org_id!, campaign_id: b.id, reference: second, amount_kes: first.amountKes } })
      paystackSays(first.reference, first.amountKes)
      await settlePayment(first.reference)
      await settlePayment(first.reference)
      paystackSays(second, first.amountKes)
      await settlePayment(second)
      expect(await db.walletTransaction.count({ where: { org_id: org_id!, kind: "top_up" } })).toBe(2)
      expect(mailTo("ADMIN").filter((m) => m.subject.startsWith("Payment not used"))).toHaveLength(1)
    })

    it("records a bank transfer once, and pays for the booking with it", async () => {
      const b = await book()
      const reference = `${tag}-FT1`
      const results = await Promise.all([bank(b.id, FULL_DAY_KES, reference), bank(b.id, FULL_DAY_KES, reference)])
      expect(results.map((r) => r.status).sort()).toEqual([201, 409])
      expect(await row(b.id)).toMatchObject({ status: "changes_requested" })
      expect((await bank(b.id, 10)).status).toBe(409)
      expect(await db.walletTransaction.count({ where: { campaign_id: b.id, kind: "top_up" } })).toBe(1)
    })

    it("keeps a part payment and asks for the rest", async () => {
      const b = await book()
      const res = await bank(b.id, 1000)
      expect(await res.json()).toMatchObject({ funded: false, dueKes: FULL_DAY_KES - 1000 })
      expect(await view(b.token)).toMatchObject({ stage: "awaiting_payment", dueKes: FULL_DAY_KES - 1000 })
      await pay(b.token)
      expect(initializeTransaction).toHaveBeenLastCalledWith(expect.objectContaining({ amountKes: FULL_DAY_KES - 1000 }))
      expect((await row(b.id)).funded_at).not.toBeNull()
    })

    it("still records a transfer that arrives after the space is gone", async () => {
      const b = await book()
      await lapse(b.id)
      await book({ email: email("two"), company: `${tag} Two` })
      const res = await bank(b.id, FULL_DAY_KES)
      expect(res.status).toBe(201)
      expect((await res.json()).spaceProblem).toBeTruthy()
      expect((await row(b.id)).funded_at).toBeNull()
      expect(await db.walletTransaction.count({ where: { campaign_id: b.id } })).toBe(1)
      // Their page must not ask for the money again.
      expect(await view(b.token)).toMatchObject({ stage: "hold_lapsed", dueKes: 0, canPay: false })
    })

    it("never offers a link holder the credit of an organization people already use", async () => {
      const org = await db.advertiserOrg.create({
        data: { name: `${tag} Existing`, members: { create: { clerk_user_id: `${tag}-boss`, is_owner: true } } },
      })
      await db.walletTransaction.create({ data: { org_id: org.id, kind: "top_up", amount_kes: 1_000_000, provider: "manual", description: tag, occurred_at: new Date() } })
      const b = await book({ orgId: org.id })
      await upload(b.token)
      expect(await view(b.token)).toMatchObject({ dueKes: FULL_DAY_KES, canSubmit: false, canClaim: false })
      expect((await send(json(), tok(b.token))).status).toBe(409)
      // Ops can spend it for them.
      expect((await opsSubmit(json(), idp(b.id))).status).toBe(200)
      expect((await row(b.id)).status).toBe("submitted")
    })

    it("asks for an email before payment only when there is none, and then keeps it", async () => {
      const b = await book({ email: null, phone: "0712345678" })
      expect(await view(b.token)).toMatchObject({ needsEmail: true })
      expect((await checkout(json({}), tok(b.token))).status).toBe(400)
      expect((await checkout(json({ email: email("late") }), tok(b.token))).status).toBe(200)
      expect((await row(b.id)).contact_email).toBe(email("late"))
      await checkout(json({ email: "thief@example.test" }), tok(b.token))
      expect((await row(b.id)).contact_email).toBe(email("late"))
    })
  })

  describe("the link", () => {
    it("is 404 when unknown, cancelled or long over", async () => {
      expect((await page(json(undefined, "GET"), tok("nope"))).status).toBe(404)
      const b = await book({}, { budget_kes: FULL_DAY_KES / 2 })
      await db.campaign.update({ where: { id: b.id }, data: { starts_on: new Date(iso(-40)), ends_on: new Date(iso(-35)) } })
      expect((await page(json(undefined, "GET"), tok(b.token))).status).toBe(404)
      const c = await book({ confirmed: true }, { budget_kes: FULL_DAY_KES / 2 })
      expect((await cancel(json(), idp(c.id))).status).toBe(200)
      expect((await page(json(undefined, "GET"), tok(c.token))).status).toBe(404)
      // Only the first one's half is still taken.
      expect(await freeUnits()).toBe(105)
    })

    it("keeps working when a newer one is made, and dies when the email is corrected", async () => {
      const b = await book()
      const again = (await (await makeLink(json({ email: false }), idp(b.id))).json()) as { url: string }
      expect((await page(json(undefined, "GET"), tok(b.token))).status).toBe(200)
      expect((await page(json(undefined, "GET"), tok(tokenOf(again.url)))).status).toBe(200)

      const res = await update(json({ contact: { contactName: "Amina", email: email("right"), phone: null } }, "PATCH"), idp(b.id))
      expect(res.status).toBe(200)
      expect((await page(json(undefined, "GET"), tok(b.token))).status).toBe(404)
      const sent = mailTo(email("right"))[0]!
      expect((await page(json(undefined, "GET"), tok(tokenOf(String(sent.props.url))))).status).toBe(200)
    })

    it("can't touch another booking's payment or files, or files ops added", async () => {
      const mine = await book({}, { budget_kes: FULL_DAY_KES / 2 })
      const other = await book({ email: email("two"), company: `${tag} Two` }, { budget_kes: FULL_DAY_KES / 2 })
      await upload(other.token)
      const reference = await pay(other.token)
      expect((await paymentStatus(json(undefined, "GET"), { params: Promise.resolve({ token: mine.token, reference }) })).status).toBe(404)
      const theirs = await db.campaignCreative.findFirstOrThrow({ where: { campaign_id: other.id } })
      const remove = (id: number) => removeArtwork(json(undefined, "DELETE"), { params: Promise.resolve({ token: mine.token, creativeId: String(id) }) })
      expect((await remove(theirs.id)).status).toBe(404)

      expect((await opsArtwork(json({ uploadId: crypto.randomUUID(), resourceType: "image", filename: "a.png", slot: "all" }), idp(mine.id))).status).toBe(201)
      const [fromOps] = (await view(mine.token)).files
      expect(fromOps).toMatchObject({ removable: false, addedBy: null })
      expect((await remove(fromOps!.id)).status).toBe(404)
      await upload(mine.token)
      const own = (await view(mine.token)).files.find((f) => f.removable)!
      expect((await remove(own.id)).status).toBe(200)
    })

    it("leaves no file in storage when the booking went to review during the upload", async () => {
      const b = await book()
      const { org_id } = await row(b.id)
      customerOrgId = org_id!
      await db.campaign.update({ where: { id: b.id }, data: { status: "submitted" } })
      for (const [name, add] of [
        ["ops", (body: unknown) => opsArtwork(json(body), idp(b.id))],
        ["link", (body: unknown) => addArtwork(json(body), tok(b.token))],
        ["advertiser", (body: unknown) => customerArtwork(typed(body), idp(b.id))],
      ] as const) {
        const uploadId = crypto.randomUUID()
        expect((await add({ uploadId, resourceType: "image", filename: "ad.png", slot: "all" })).status, name).toBe(409)
        expect(destroyPrivateAsset, name).toHaveBeenLastCalledWith(`media/${org_id}/${uploadId}`, "image")
        // Without an upload there is nothing to clean up.
        expect((await add({ mediaAssetId: 1, slot: "all" })).status, name).toBe(409)
      }
      expect(destroyPrivateAsset).toHaveBeenCalledTimes(3)
      expect(await db.campaignCreative.count({ where: { campaign_id: b.id } })).toBe(0)
    })

    it("leaves no file in storage when the booking is full, and gives no ticket for one more", async () => {
      const b = await book()
      const { org_id } = await row(b.id)
      const filler = await db.mediaAsset.create({ data: { org_id, name: `${tag} filler`, cloudinary_public_id: `${tag}-filler`, content_type: "image/png", size_bytes: 1, width: 960, height: 320 } })
      for (let i = 0; i < MAX_CREATIVES_PER_CAMPAIGN; i++) await db.campaignCreative.create({ data: { campaign_id: b.id, media_asset_id: filler.id, slot: `s${i}` } })

      customerOrgId = org_id!
      for (const [name, add] of [
        ["ops", (body: unknown) => opsArtwork(json(body), idp(b.id))],
        ["link", (body: unknown) => addArtwork(json(body), tok(b.token))],
        ["advertiser", (body: unknown) => customerArtwork(typed(body), idp(b.id))],
      ] as const) {
        const uploadId = crypto.randomUUID()
        const answer = await add({ uploadId, resourceType: "image", filename: "ad.png", slot: "all" })
        expect(answer.status, name).toBe(400)
        expect(((await answer.json()) as { error: string }).error, name).toMatch(/at most 6 files/)
        expect(destroyPrivateAsset, name).toHaveBeenLastCalledWith(`media/${org_id}/${uploadId}`, "image")
      }
      expect(destroyPrivateAsset).toHaveBeenCalledTimes(3)
      const wanted = { contentType: "image/png", sizeBytes: 1000 }
      expect((await opsTicket(json(wanted), idp(b.id))).status).toBe(400)
      expect((await ticket(json(wanted), tok(b.token))).status).toBe(400)
    })

    it("waits for the organization before it holds the campaign, as payments do", async () => {
      const b = await book()
      const org_id = (await row(b.id)).org_id!
      customerOrgId = org_id
      const file = await db.mediaAsset.create({ data: { org_id, name: `${tag} file`, cloudinary_public_id: `${tag}-file`, content_type: "image/png", size_bytes: 1, width: 960, height: 320 } })
      const direct = () => json({ uploadId: crypto.randomUUID(), resourceType: "image", filename: "ad.png", slot: "all" })
      for (const [name, act] of [
        ["ops", () => opsArtwork(direct(), idp(b.id))],
        ["link", () => addArtwork(direct(), tok(b.token))],
        ["library", () => customerArtwork(typed({ mediaAssetId: file.id }), idp(b.id))],
        ["report link", () => createShareLink(org_id, b.id, "user_1")],
        ["clean-up", () => purgeBookingOrg({ id: org_id, mediaAssets: [] })],
      ] as [string, () => Promise<unknown>][]) {
        // What a payment does: the organization, then the campaign. NOWAIT fails where the two would deadlock.
        let other: Promise<unknown> | undefined
        const payment = db.$transaction(async (tx) => {
          await lockOrg(tx, org_id)
          other = act()
          other.catch(() => undefined)
          await vi.waitFor(async () => {
            const [waiting] = await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))`
            expect(waiting!.n, `${name} waits`).toBe(1)
          }, 5000)
          await tx.$queryRaw`SELECT id FROM campaigns WHERE id = ${b.id} FOR UPDATE NOWAIT`
        }, { timeout: 15_000 })
        await expect(payment, name).resolves.toBeUndefined()
        const answer = await other
        if (answer instanceof Response) expect(answer.status, name).toBe(201)
      }
    })

    it("refuses artwork of the wrong shape, and any artwork once in review", async () => {
      const b = await book()
      details.mockResolvedValueOnce({ format: "png", sizeBytes: 1000, width: 400, height: 400, durationSeconds: null })
      expect((await upload(b.token)).status).toBe(400)
      await upload(b.token)
      await pay(b.token)
      expect((await upload(b.token)).status).toBe(409)
      expect((await addArtwork(json({ uploadId: crypto.randomUUID(), resourceType: "image", slot: "all" }), tok(b.token))).status).toBe(409)
    })

    it("is rate limited", async () => {
      limited.mockResolvedValue(new Response(null, { status: 429 }))
      expect((await page(json(undefined, "GET"), tok("guess"))).status).toBe(429)
    })
  })

  describe("taking over the organization", () => {
    const start = async () => {
      const b = await book()
      expect((await account(json(), tok(b.token))).status).toBe(200)
      return { ...b, claimed: claimToken() }
    }

    it("is refused to anyone signed in with another email", async () => {
      const { claimed, id } = await start()
      as("thief")
      expect((await claim(json({}), tok(claimed))).status).toBe(403)
      expect(await db.advertiserMember.count({ where: { org_id: (await row(id)).org_id! } })).toBe(0)
    })

    it("lets in one of two people at once, and leaves the other's invitation unused", async () => {
      const { claimed, id } = await start()
      const org_id = (await row(id)).org_id!
      const { mintClaimLink } = await import("@/lib/bookings/booking-claim")
      const second = tokenOf((await mintClaimLink(org_id, email("two")))!)
      as("amina")
      const first = claim(json({}), tok(claimed))
      await new Promise((r) => setTimeout(r, 0))
      const one = await first
      as("two")
      const two = await claim(json({}), tok(second))
      expect([one.status, two.status].sort()).toEqual([200, 404])
      expect(await db.advertiserMember.count({ where: { org_id } })).toBe(1)
      expect((await db.advertiserInvitation.findFirstOrThrow({ where: { org_id, email: email("two") } })).accepted_at).toBeNull()
    })

    it("never replaces an organization the person already uses", async () => {
      const { claimed } = await start()
      as("amina")
      const mine = await db.advertiserOrg.create({
        data: { name: `${tag} Mine`, members: { create: { clerk_user_id: customerId, is_owner: true } }, campaigns: { create: { name: "real", clerk_user_id: customerId } } },
      })
      expect(await (await claimPreview(json(undefined, "GET"), tok(claimed))).json()).toMatchObject({ conflict: "has_organization" })
      expect((await claim(json({ leaveSoleOrg: true }), tok(claimed))).status).toBe(409)
      expect(await db.advertiserOrg.count({ where: { id: mine.id, deleted_at: null } })).toBe(1)
    })

    it("replaces the empty one signing up made, once they say so", async () => {
      const { claimed, id } = await start()
      as("amina")
      await db.advertiserOrg.create({ data: { name: `${tag} Empty`, members: { create: { clerk_user_id: customerId, is_owner: true } } } })
      expect((await claim(json({}), tok(claimed))).status).toBe(409)
      expect((await claim(json({ leaveSoleOrg: true }), tok(claimed))).status).toBe(200)
      expect(await db.advertiserMember.findFirst({ where: { clerk_user_id: customerId } })).toMatchObject({ org_id: (await row(id)).org_id, is_owner: true })
    })

    it("stops working when ops corrects the email", async () => {
      const { claimed, id } = await start()
      await update(json({ contact: { contactName: "Amina", email: email("right"), phone: null } }, "PATCH"), idp(id))
      as("amina")
      expect((await claim(json({}), tok(claimed))).status).toBe(404)
    })
  })

  it("warns before making the same customer or booking twice", async () => {
    const b = await book({}, { budget_kes: FULL_DAY_KES / 2 })
    const res = await create(json(body({}, { budget_kes: FULL_DAY_KES / 2 })))
    expect(res.status).toBe(409)
    expect((await res.json()).issues.matches).toEqual([expect.objectContaining({ exact: true, orgId: (await row(b.id)).org_id })])
    const twin = await create(json(body({ orgId: (await row(b.id)).org_id }, { budget_kes: FULL_DAY_KES / 2 })))
    expect((await twin.json()).issues.duplicate).toMatchObject({ id: b.id })
    expect((await create(json(body({ confirmed: true }, { budget_kes: FULL_DAY_KES / 2 })))).status).toBe(201)
  })

  it("finds a caller by a phone number typed another way", async () => {
    await book({ email: null, phone: "+254 712 999 111" })
    const res = await customers(new Request("http://localhost/x?phone=0712999111"))
    expect(((await res.json()) as { items: { name: string }[] }).items.map((i) => i.name)).toContain(`${tag} Java`)
  })

  it("gives the money back as credit when a paid booking is cancelled", async () => {
    const b = await book()
    await bank(b.id, FULL_DAY_KES)
    expect((await cancel(json(), idp(b.id))).status).toBe(200)
    expect(await row(b.id)).toMatchObject({ status: "cancelled", funded_at: null })
    expect(await freeUnits()).toBe(210)
    expect(String(mailTo(email()).pop()!.props.body)).toContain("in your balance")
    expect(String(mailTo(email()).pop()!.props.body)).not.toContain("new artwork")
  })

  it("says that new artwork won't be used either when the booking is cancelled", async () => {
    const b = await book()
    await upload(b.token)
    await bank(b.id, FULL_DAY_KES)
    await db.campaign.update({ where: { id: b.id }, data: { status: "approved" } })
    await db.campaignCreativeChange.create({ data: { campaign_id: b.id, status: "pending", slot: "all", old_name: "old.png", new_name: "new.png", requested_by: "x" } })
    expect((await cancel(json(), idp(b.id))).status).toBe(200)
    expect(await db.campaignCreativeChange.findFirst({ where: { campaign_id: b.id } })).toMatchObject({ status: "cancelled" })
    expect(String(mailTo(email()).pop()!.props.body)).toContain("The new artwork you sent won't be used either.")
  })

  it("won't let the budget change once paid, but the dates can move", async () => {
    const b = await book()
    await bank(b.id, FULL_DAY_KES)
    expect((await update(json({ brief: { budget_kes: 1 } }, "PATCH"), idp(b.id))).status).toBe(409)
    expect((await update(json({ brief: { starts_on: iso(START + 1), ends_on: iso(START + 1) } }, "PATCH"), idp(b.id))).status).toBe(200)
    expect(toDayIso((await row(b.id)).starts_on!)).toBe(iso(START + 1))
    expect(await freeUnits()).toBe(210)
  })

  it("lists what is waiting on a customer", async () => {
    const b = await book()
    const { items } = (await (await listBookings()).json()) as { items: OpsBookingDto[] }
    expect(items.find((i) => i.id === b.id)).toMatchObject({ stage: "awaiting_payment", noAccount: true, dueKes: FULL_DAY_KES, email: email() })
  })

  it("reminds, then says it lapsed, once each", async () => {
    const b = await book({ holdDays: 1 })
    mail.length = 0
    await runBookingReminders()
    await runBookingReminders()
    expect(mailTo(email()).map((m) => m.subject)).toEqual([expect.stringMatching(/^Your booking is about to be released: /)])
    await lapse(b.id)
    await runBookingReminders()
    await runBookingReminders()
    expect(mailTo(email())).toHaveLength(2)
    expect(mailTo("ADMIN").filter((m) => m.subject.includes(tag))).toHaveLength(1)
  })

  it("asks ops to call when there is no email", async () => {
    await book({ email: null, phone: "0712345678", holdDays: 1 })
    mail.length = 0
    await runBookingReminders()
    expect(mailTo("ADMIN").some((m) => m.subject === "Call Amina on 0712345678")).toBe(true)
  })

  it("chases missing artwork before a paid campaign starts", async () => {
    const b = await book({}, { starts_on: iso(2), ends_on: iso(2) })
    await bank(b.id, FULL_DAY_KES)
    mail.length = 0
    await runBookingReminders()
    await runBookingReminders()
    expect(mailTo(email()).map((m) => m.subject)).toEqual([expect.stringMatching(/^We still need your artwork: /)])
  })

  it("forgets a caller who never paid after 90 days, and nobody who did", async () => {
    const gone = await book({}, { budget_kes: FULL_DAY_KES / 4 })
    await upload(gone.token)
    const paid = await book({ email: email("paid"), company: `${tag} Paid` }, { budget_kes: FULL_DAY_KES / 4 })
    await bank(paid.id, FULL_DAY_KES / 4)
    const recent = await book({ email: email("recent"), company: `${tag} Recent` }, { budget_kes: FULL_DAY_KES / 4 })
    await db.$executeRaw`UPDATE campaigns SET updated_at = now() - interval '91 days' WHERE id IN (${gone.id}, ${paid.id})`

    // Only this test's own: the rest of the shared database is not ours to purge.
    const ids = [gone, paid, recent].map((b) => row(b.id).then((c) => c.org_id))
    const mine = await Promise.all(ids)
    const stale = (await staleBookingOrgs(new Date())).filter((o) => mine.includes(o.id))
    expect(stale.map((o) => o.id)).toEqual([mine[0]])
    await purgeBookingOrg(stale[0]!)
    expect(await row(gone.id)).toMatchObject({ contact_name: null, contact_email: null, contact_phone: null, status: "cancelled" })
    expect(destroyed).toHaveBeenCalledTimes(1)
    expect((await page(json(undefined, "GET"), tok(gone.token))).status).toBe(404)
    expect((await row(paid.id)).contact_email).toBe(email("paid"))
    expect((await row(recent.id)).contact_email).toBe(email("recent"))
  })
})
