import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"

const paystack = vi.hoisted(() => ({
  verifyTransaction: vi.fn(),
  initializeTransaction: vi.fn(),
  bulkTransfer: vi.fn(),
  createTransferRecipient: vi.fn(),
  getKesBalance: vi.fn(),
}))
vi.mock("@/lib/payments/paystack", async () => ({ ...(await vi.importActual<typeof import("@/lib/payments/paystack")>("@/lib/payments/paystack")), ...paystack }))
vi.mock("@/lib/payments/money-notify", () => ({
  notifyPaymentReceived: vi.fn(async () => undefined),
  notifyPaymentNotApplied: vi.fn(async () => undefined),
  notifyPaymentFailed: vi.fn(async () => undefined),
  notifyPaymentMismatch: vi.fn(async () => undefined),
  notifyDocumentPaid: vi.fn(async () => undefined),
  notifyPayoutUpdate: vi.fn(async () => undefined),
  emailPayout: vi.fn(async () => undefined),
  alertOpsFinance: vi.fn(async () => undefined),
}))
vi.mock("@/lib/pauses", async () => ({
  ...(await vi.importActual<typeof import("@/lib/pauses")>("@/lib/pauses")),
  assertNotPaused: vi.fn(async () => undefined),
  pausedResponse: vi.fn(async () => null),
}))
vi.mock("@/lib/customer/customer-clerk", () => ({ getCustomerEmail: vi.fn(async () => "payer@example.test"), customerClerkClient: {} }))
vi.mock("@/lib/campaigns/campaign-store", async () => ({
  ...(await vi.importActual<typeof import("@/lib/campaigns/campaign-store")>("@/lib/campaigns/campaign-store")),
  isReadyToSubmit: async () => true,
  missingCampaignFields: () => [],
  missingCampaignCreatives: () => [],
}))
vi.mock("@/lib/campaigns/submit-campaign", async () => ({
  ...(await vi.importActual<typeof import("@/lib/campaigns/submit-campaign")>("@/lib/campaigns/submit-campaign")),
  announceCampaignSubmitted: vi.fn(async () => undefined),
}))
let access = { userId: "payer", orgId: 0 }
vi.mock("@/lib/api-utils", async () => ({
  ...(await vi.importActual<typeof import("@/lib/api-utils")>("@/lib/api-utils")),
  // Past the guard on purpose: its answer can be a minute old, so the money code must refuse by itself.
  requireCustomerPermissionAccess: vi.fn(async () => ({ access })),
}))

import { POST as submitRoute } from "@/app/v1/customer/campaigns/[id]/submit/route"
import { POST as topUpRoute } from "@/app/v1/customer/payments/top-up/route"
import { AccountRestrictedError, forgetRestrictions } from "@/lib/access/restrictions"
import { alertOpsFinance, notifyPaymentNotApplied, notifyPaymentReceived } from "@/lib/payments/money-notify"
import { disburse, timing } from "./payouts"
import { settlePayment } from "./settle-payment"
import { startCheckout } from "./start-checkout"

const databaseUrl = testDatabaseUrl()
const DAY = 86_400_000

describe.skipIf(!databaseUrl)("money while somebody is restricted", { timeout: 60_000 }, () => {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
  const tag = `restricted-money-${Date.now()}`
  const payer = `${tag}-payer`
  const REASON = `${tag} private`
  let orgId = 0
  let seq = 0

  const restriction = (subject_type: string, subject_id: string, over: object = {}) => ({
    subject_type,
    subject_id,
    kind: "suspend",
    reason: REASON,
    public_message: "Unpaid invoices.",
    created_by_clerk_id: "ops_1",
    created_by_email: "ops@admobihq.com",
    ...over,
  })
  const suspend = (over: object = {}) => prisma.accountRestriction.create({ data: restriction("org", String(orgId), over) })
  const lift = () => prisma.accountRestriction.deleteMany({ where: { reason: REASON } })

  const campaign = (over: object = {}) =>
    prisma.campaign.create({
      data: { clerk_user_id: tag, org_id: orgId, name: `${tag} c`, budget_kes: 5000, status: "draft", starts_on: new Date(Date.now() + 5 * DAY), ends_on: new Date(Date.now() + 15 * DAY), ...over },
    })
  const payment = async (campaignId: number | null, over: object = {}) => {
    seq += 1
    const reference = `adm-pay-${tag.slice(-6)}${String(seq).padStart(6, "0")}`
    await prisma.payment.create({ data: { org_id: orgId, campaign_id: campaignId, reference, amount_kes: 5000, created_by: payer, ...over } })
    paystack.verifyTransaction.mockResolvedValue({
      id: Date.now() * 10 + seq, status: "success", reference, amount: 500_000, currency: "KES", channel: "mobile_money", fees: 0, paid_at: new Date().toISOString(), gateway_response: "Approved",
    })
    return reference
  }
  const balance = async () => Number((await prisma.walletTransaction.aggregate({ where: { org_id: orgId }, _sum: { amount_kes: true } }))._sum.amount_kes ?? 0)
  const topUp = (amount: number) => prisma.walletTransaction.create({ data: { org_id: orgId, kind: "top_up", amount_kes: amount, provider: "manual", description: tag, occurred_at: new Date() } })

  const wipe = async () => {
    await lift()
    await prisma.invoice.deleteMany({ where: { org_id: orgId } })
    await prisma.payment.deleteMany({ where: { org_id: orgId } })
    await prisma.walletTransaction.deleteMany({ where: { org_id: orgId } })
    await prisma.campaign.deleteMany({ where: { clerk_user_id: tag } })
    await prisma.payout.deleteMany({ where: { initiated_by_email: tag } })
    forgetRestrictions()
  }
  beforeAll(async () => {
    process.env.PAYSTACK_CALLBACK_URL = "https://app.test/billing/payment-return"
    orgId = (await prisma.advertiserOrg.create({ data: { name: tag } })).id
    access = { userId: payer, orgId }
  })
  beforeEach(async () => {
    vi.clearAllMocks()
    paystack.initializeTransaction.mockResolvedValue({ authorizationUrl: "https://checkout.paystack.com/abc", accessCode: "abc" })
    await wipe()
  })
  afterAll(async () => {
    await wipe()
    await prisma.payout.deleteMany({ where: { driverProfile: { clerk_user_id: { startsWith: tag } } } })
    await prisma.driverProfile.deleteMany({ where: { clerk_user_id: { startsWith: tag } } })
    await prisma.advertiserOrg.deleteMany({ where: { id: orgId } })
    await prisma.$disconnect()
  })

  describe("a suspended organization", () => {
    it("can't open a payment page, nor go back to one already open", async () => {
      const input = { orgId, campaignId: null, amountKes: 500, userId: payer, email: "payer@example.test" }
      await startCheckout(input)
      await suspend()
      await expect(startCheckout(input)).rejects.toBeInstanceOf(AccountRestrictedError)
      await expect(startCheckout({ ...input, billingDocumentId: 1 })).rejects.toBeInstanceOf(AccountRestrictedError)
      const res = await topUpRoute(new Request("http://localhost", { method: "POST", body: JSON.stringify({ amountKes: 500 }) }))
      const body = await res.json()
      expect([res.status, body.code]).toEqual([403, "account_restricted"])
      expect(JSON.stringify(body)).not.toContain("private")
      expect(paystack.initializeTransaction).toHaveBeenCalledTimes(1)
    })

    it("can again once the suspension has ended by itself", async () => {
      await suspend({ ends_at: new Date(Date.now() - 1000) })
      await expect(startCheckout({ orgId, campaignId: null, amountKes: 500, userId: payer, email: "p@example.test" })).resolves.toMatchObject({ amountKes: 500 })
    })

    it("keeps what it pays on a page opened earlier as balance, starts nothing, and finance hears once", async () => {
      const c = await campaign()
      const reference = await payment(c.id)
      await suspend()
      expect(await settlePayment(reference)).toBe("settled")
      expect(await settlePayment(reference)).toBe("already_settled")
      expect(await prisma.campaign.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ status: "draft", funded_at: null, submitted_at: null })
      expect(await balance()).toBe(5000)
      expect(alertOpsFinance).toHaveBeenCalledTimes(1)
      expect(vi.mocked(alertOpsFinance).mock.calls[0]![0]).toMatchObject({ email: true, body: expect.stringContaining("was not started") })
      expect(notifyPaymentReceived).toHaveBeenCalledWith(expect.objectContaining({ campaign: null }))
      expect(notifyPaymentNotApplied).not.toHaveBeenCalled()
    })

    it("is seen by a settlement that was waiting for the lock while it was being placed", async () => {
      const c = await campaign()
      const reference = await payment(c.id)
      let settling: Promise<unknown> = Promise.resolve()
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM advertiser_orgs WHERE id = ${orgId} FOR UPDATE`
        settling = settlePayment(reference)
        await new Promise((resolve) => setTimeout(resolve, 700))
        await tx.accountRestriction.create({ data: restriction("org", String(orgId)) })
      }, { timeout: 10_000 })
      expect(await settling).toBe("settled")
      expect((await prisma.campaign.findUniqueOrThrow({ where: { id: c.id } })).funded_at).toBeNull()
      expect(await balance()).toBe(5000)
    })

    it("can't start a campaign from its balance, nor send a paid one back to review", async () => {
      await topUp(20_000)
      const fresh = await campaign()
      const paid = await campaign({ status: "changes_requested", funded_at: new Date() })
      const submit = (id: number) => submitRoute(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ id: String(id) }) })
      await suspend()
      for (const c of [fresh, paid]) {
        const res = await submit(c.id)
        expect([res.status, (await res.json()).code]).toEqual([403, "account_restricted"])
        expect((await prisma.campaign.findUniqueOrThrow({ where: { id: c.id } })).status).toBe(c.status)
      }
      await lift()
      expect((await submit(fresh.id)).status).toBe(200)
    })

    it("leaves a campaign that is already paid and running alone", async () => {
      const running = await campaign({ status: "approved", funded_at: new Date() })
      await suspend()
      await settlePayment(await payment(running.id))
      expect(await prisma.campaign.findUniqueOrThrow({ where: { id: running.id } })).toMatchObject({ status: "approved", funded_at: running.funded_at })
      expect(vi.mocked(alertOpsFinance).mock.calls[0]![0].body).not.toContain("not started")
    })
  })

  it("suspending, paying, submitting, approving and deleting at once never wait for each other forever", async () => {
    const { suspendOrg } = await import("@/lib/access/account-controls")
    const { retireOrg } = await import("@/lib/advertiser/advertiser-org")
    const { reviewCampaign } = await import("@/lib/campaigns/review-campaign")
    const home = orgId
    try {
      for (let round = 0; round < 6; round++) {
        const name = `${tag} crowd ${round}`
        orgId = (await prisma.advertiserOrg.create({ data: { name } })).id
        access = { userId: payer, orgId }
        const [draft, waiting] = [await campaign(), await campaign({ status: "submitted", funded_at: new Date() })]
        const reference = await payment(draft.id)
        const ops = { userId: "ops", email: "ops@admobihq.com" }
        const work = [
          () => settlePayment(reference),
          () => submitRoute(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ id: String(draft.id) }) }),
          () => reviewCampaign(ops as never, waiting.id, { decision: "approved" }),
          () => suspendOrg(orgId, { kind: "suspend", reason: REASON, publicMessage: "Unpaid.", confirm: name }, ops),
          ...(round % 2 ? [() => retireOrg(orgId)] : []),
        ]
        // A different one starts first each time.
        const results = await Promise.allSettled([...work.slice(round % work.length), ...work.slice(0, round % work.length)].map((start) => start()))
        // Only the suspension may be refused, when the organization was deleted first.
        for (const r of results) if (r.status === "rejected") expect(r.reason).toMatchObject({ status: 409 })
        await prisma.auditEvent.deleteMany({ where: { org_id: orgId } })
        await prisma.invoice.deleteMany({ where: { org_id: orgId } })
        await prisma.payment.deleteMany({ where: { org_id: orgId } })
        await prisma.walletTransaction.deleteMany({ where: { org_id: orgId } })
        await prisma.campaign.deleteMany({ where: { org_id: orgId } })
        await prisma.advertiserOrg.deleteMany({ where: { id: orgId } })
      }
    } finally {
      orgId = home
      access = { userId: payer, orgId }
    }
  })

  it("a page opened by someone banned since starts nothing either", async () => {
    const c = await campaign()
    const reference = await payment(c.id)
    await prisma.accountRestriction.create({ data: restriction("customer", payer, { kind: "ban" }) })
    await settlePayment(reference)
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: c.id } })).status).toBe("draft")
    expect(await balance()).toBe(5000)
    expect(alertOpsFinance).toHaveBeenCalledTimes(1)
  })

  describe("a payout hold", () => {
    const driver = async (name: string) =>
      prisma.driverProfile.create({ data: { clerk_user_id: `${tag}-${name}-${(seq += 1)}`, full_name: name, status: "approved", payout_method: "mpesa", payout_mpesa_msisdn: "254712345678", paystack_recipient_code: `RCP_${name}` } })
    const payout = (driver_profile_id: number, over: object = {}) =>
      prisma.payout.create({ data: { driver_profile_id, amount_kes: 1000, period_month: new Date("2026-12-01"), provider: "paystack", initiated_by_email: tag, ...over } })
    const hold = (userId: string) => prisma.accountRestriction.create({ data: restriction("driver", userId, { kind: "payout_hold", public_message: null }) })
    const row = (id: number) => prisma.payout.findUniqueOrThrow({ where: { id } })
    const sentReferences = () => paystack.bulkTransfer.mock.calls.flatMap((call) => (call[0] as { reference: string }[]).map((t) => t.reference))

    beforeEach(() => {
      paystack.getKesBalance.mockResolvedValue(10_000_000)
      paystack.bulkTransfer.mockResolvedValue(undefined)
      timing.wait = async () => undefined
    })

    it("placed while a payout is pending keeps it pending, and the others go", async () => {
      const [held, free] = [await driver("held"), await driver("free")]
      const [a, b] = [await payout(held.id), await payout(free.id)]
      await hold(held.clerk_user_id)
      expect(await disburse([a.id, b.id], tag)).toEqual({ queued: 1, skipped: [{ id: a.id, reason: "On hold" }] })
      expect(await row(a.id)).toMatchObject({ status: "pending", reference: null, amount_kes: a.amount_kes })
      expect((await row(b.id)).status).toBe("processing")
      // The balance only has to cover what is sent.
      await lift()
      expect((await disburse([a.id], tag)).queued).toBe(1)
    })

    it("placed while the payout is being prepared stops the claim", async () => {
      const held = await driver("held")
      const p = await payout(held.id, { status: "failed", failure_reason: "Wrong number", reference: `${tag}-ref` })
      paystack.getKesBalance.mockImplementation(async () => {
        await hold(held.clerk_user_id)
        return 10_000_000
      })
      expect(await disburse([p.id], tag)).toEqual({ queued: 0, skipped: [{ id: p.id, reason: "On hold" }] })
      expect(await row(p.id)).toMatchObject({ status: "failed", failure_reason: "Wrong number", reference: `${tag}-ref` })
      expect(paystack.bulkTransfer).not.toHaveBeenCalled()
    })

    it("placed between two batches puts the unsent ones back exactly as they were", async () => {
      const [first, held] = [await driver("first"), await driver("held")]
      await prisma.payout.createMany({ data: Array.from({ length: 100 }, () => ({ driver_profile_id: first.id, amount_kes: 10, period_month: new Date("2026-12-01"), provider: "paystack", initiated_by_email: tag })) })
      const paidAt = new Date("2026-12-02T08:30:00.000Z")
      const pending = await payout(held.id)
      const reversed = await payout(held.id, { status: "reversed", reference: `${tag}-old`, transfer_code: "TRF_1", paid_at: paidAt, fee_kes: 20.5, failure_reason: "Came back" })
      const ids = (await prisma.payout.findMany({ where: { initiated_by_email: tag }, select: { id: true } })).map((r) => r.id)
      timing.wait = async () => void (await hold(held.clerk_user_id))
      const result = await disburse(ids, tag)
      expect(result.queued).toBe(100)
      expect(result.skipped).toEqual([pending.id, reversed.id].map((id) => ({ id, reason: "On hold" })))
      expect(sentReferences()).toHaveLength(100)
      expect(await row(pending.id)).toMatchObject({ status: "pending", reference: null })
      expect(await row(reversed.id)).toMatchObject({ status: "reversed", reference: `${tag}-old`, transfer_code: "TRF_1", paid_at: paidAt, failure_reason: "Came back" })
      expect(Number((await row(reversed.id)).fee_kes)).toBe(20.5)
    })

    it("shows in the payout run, with what is still owed", async () => {
      const held = await driver("held")
      await payout(held.id)
      const placed = await hold(held.clerk_user_id)
      const api = await import("@/lib/api-utils")
      vi.spyOn(api, "requireOpsPermissionAccess").mockResolvedValue({ access: { userId: "ops", email: tag } } as never)
      const { GET } = await import("@/app/v1/ops/payouts/route")
      const { drivers } = (await (await GET(new Request("http://localhost?month=2026-12"))).json()) as { drivers: { driverProfileId: number }[] }
      expect(drivers.find((d) => d.driverProfileId === held.id)).toMatchObject({ driverUserId: held.clerk_user_id, hold: { id: placed.id, reason: REASON }, payout: { amountKes: 1000, status: "pending" } })
    })
  })
})
