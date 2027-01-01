import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { queryFinanceOverview } from "@workspace/ops-queries"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { nairobiDay, type BillingDocumentInput } from "@workspace/ops-contracts"

import { testDatabaseUrl } from "@/lib/test-database-url"

const databaseUrl = testDatabaseUrl()
let orgId = 0
let denied: string[] = []

vi.mock("@/lib/api-utils", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api-utils")>("@/lib/api-utils")
  return {
    ...actual,
    requireCustomerPermissionAccess: vi.fn(async (permission: string) =>
      denied.includes(permission) ? { error: actual.jsonError("Forbidden", 403) } : { access: { userId: "user_docpay", orgId } },
    ),
  }
})
vi.mock("@/lib/audit", () => ({ auditFromCustomerUser: vi.fn(async () => undefined) }))
vi.mock("@/lib/customer/customer-clerk", () => ({ getCustomerEmail: vi.fn(async () => "payer@x.co") }))
const paystack = { initialize: vi.fn(), verify: vi.fn(), createRefund: vi.fn(), listRefunds: vi.fn(), get: vi.fn() }
vi.mock("@/lib/payments/paystack", async () => ({
  ...(await vi.importActual<typeof import("@/lib/payments/paystack")>("@/lib/payments/paystack")),
  initializeTransaction: (...a: unknown[]) => paystack.initialize(...a),
  verifyTransaction: (...a: unknown[]) => paystack.verify(...a),
  createRefund: (...a: unknown[]) => paystack.createRefund(...a),
  listRefunds: (...a: unknown[]) => paystack.listRefunds(...a),
  paystackGet: (...a: unknown[]) => paystack.get(...a),
}))
vi.mock("@/lib/payments/money-notify", () => ({
  notifyPaymentReceived: vi.fn(async () => undefined),
  notifyDocumentPaid: vi.fn(async () => undefined),
  notifyPaymentNotApplied: vi.fn(async () => undefined),
  notifyPaymentFailed: vi.fn(async () => undefined),
  notifyPaymentMismatch: vi.fn(async () => undefined),
  notifyRefundUpdate: vi.fn(async () => undefined),
  notifyQuoteAnswered: vi.fn(async () => undefined),
  alertOpsFinance: vi.fn(async () => undefined),
}))
let paused = false
vi.mock("@/lib/pauses", async () => {
  const actual = await vi.importActual<typeof import("@/lib/pauses")>("@/lib/pauses")
  return {
    ...actual,
    assertNotPaused: vi.fn(async () => {
      if (paused) throw new actual.PausedError("Back soon")
    }),
  }
})

import { POST as checkoutRoute } from "@/app/v1/customer/finance/documents/[id]/checkout/route"
import { POST as decisionRoute } from "@/app/v1/customer/finance/documents/[id]/decision/route"
import { GET as listRoute } from "@/app/v1/customer/finance/documents/route"
import { GET as statusRoute } from "@/app/v1/customer/payments/[reference]/route"
import { POST as topUpRoute } from "@/app/v1/customer/payments/top-up/route"
import { changeBillingStatus, convertQuoteToInvoice, createBillingDocument, getBillingDocument, recordBillingPayment } from "@/lib/billing/documents"
import { opsDb } from "@/lib/ops-db"
import { countUnseenPayments } from "@workspace/ops-queries"
import { handleDisputeEvent } from "./disputes"
import { reconcileStalePayments } from "./finance-daily"
import * as notify from "./money-notify"
import { PaystackError } from "./paystack"
import { applyPaystackRefunds, handleRefundEvent, refundCredit } from "./refunds"
import { settlePayment } from "./settle-payment"
import { refreshPayment } from "./start-checkout"

const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) })
const request = (body?: unknown) =>
  new Request("http://localhost/x", { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) })

describe.skipIf(!databaseUrl)("paying a billing document online", { timeout: 60_000 }, () => {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
  const tag = `docpay-${Date.now()}`
  // Ids Paystack would give out: unique across runs.
  let seq = Date.now() % 1_000_000_000
  let otherOrgId = 0
  let flagBefore: { enabled: boolean } | null = null

  const setFlag = (enabled: boolean) =>
    prisma.platformFlag.upsert({
      where: { key: "invoice_payments" },
      create: { key: "invoice_payments", enabled, updated_by_email: tag },
      update: { enabled },
    })

  const input = (over: Partial<BillingDocumentInput> = {}): BillingDocumentInput => ({
    kind: "invoice",
    orgId,
    campaignId: null,
    customer: { name: tag, contact: "", email: "", phone: "", address: "", taxPin: "", reference: "" },
    issueDate: "2026-11-21",
    dueDate: "2099-12-31",
    reference: tag,
    lines: [{ description: "Design work", unit: "", quantity: 1, unitPriceKes: 1000, taxable: false }],
    discountPct: 0,
    taxPct: 0,
    feeLabel: "",
    feeKes: 0,
    note: "",
    paymentInstructions: "",
    terms: "",
    ...over,
  })
  const priced = (unitPriceKes: number) => [{ description: "Design work", unit: "", quantity: 1, unitPriceKes, taxable: false }]
  const sent = async (over: Partial<BillingDocumentInput> = {}) => {
    const doc = await createBillingDocument(input(over), tag)
    await changeBillingStatus(doc.id, "send")
    return doc
  }

  const checkout = (id: number) => checkoutRoute(request(), params(id))
  const decide = (id: number, body: unknown) => decisionRoute(request(body), params(id))
  const paidTx = (reference: string, kes: number, over: object = {}) => ({
    id: ++seq, status: "success", reference, amount: kes * 100, currency: "KES", channel: "mobile_money",
    fees: 2900, paid_at: new Date().toISOString(), gateway_response: "Approved", ...over,
  })
  /** Opens a checkout on the document and pays it. */
  const payOnline = async (id: number, kes = 1000) => {
    const { reference } = await (await checkout(id)).json()
    paystack.verify.mockResolvedValue(paidTx(reference, kes))
    expect(await settlePayment(reference)).toBe("settled")
    return prisma.payment.findUniqueOrThrow({ where: { reference } })
  }
  const dashboardRefund = (kes: number, over: object = {}) => ({
    id: ++seq, transaction: 1, amount: kes * 100, currency: "KES", status: "pending", merchant_note: null, refunded_by: "owner@x", ...over,
  })
  const doc = async (id: number) => (await getBillingDocument(id))!
  const expectNoWallet = async () => {
    expect(await prisma.walletTransaction.count({ where: { org_id: orgId } })).toBe(0)
    expect(await prisma.invoice.count({ where: { org_id: orgId } })).toBe(0)
  }

  const clean = async () => {
    const mine = { org_id: { in: [orgId, otherOrgId] } }
    await prisma.billingDocumentPayment.deleteMany({ where: { document: { reference: tag } } })
    await prisma.refund.deleteMany({ where: mine })
    await prisma.invoice.deleteMany({ where: mine })
    await prisma.payment.deleteMany({ where: mine })
    await prisma.walletTransaction.deleteMany({ where: mine })
    await prisma.billingDocument.deleteMany({ where: { reference: tag } })
    await prisma.campaign.deleteMany({ where: { clerk_user_id: tag } })
  }

  beforeAll(async () => {
    process.env.PAYSTACK_CALLBACK_URL = "https://app.test/billing/payment-return"
    flagBefore = await prisma.platformFlag.findUnique({ where: { key: "invoice_payments" }, select: { enabled: true } })
    orgId = (await prisma.advertiserOrg.create({ data: { name: `${tag} A` } })).id
    otherOrgId = (await prisma.advertiserOrg.create({ data: { name: `${tag} B` } })).id
  })
  beforeEach(async () => {
    denied = []
    paused = false
    vi.clearAllMocks()
    paystack.initialize.mockImplementation(async () => ({ authorizationUrl: `https://checkout.paystack.com/${++seq}`, accessCode: "abc" }))
    paystack.verify.mockReset()
    await clean()
    await setFlag(true)
  })
  afterAll(async () => {
    await clean()
    if (flagBefore) await setFlag(flagBefore.enabled)
    else await prisma.platformFlag.deleteMany({ where: { key: "invoice_payments" } })
    await prisma.advertiserOrg.deleteMany({ where: { id: { in: [orgId, otherOrgId] } } })
    await prisma.$disconnect()
  })

  describe("checkout", () => {
    it("charges exactly what is still owed and keeps the campaign out of it", async () => {
      const campaign = await prisma.campaign.create({ data: { clerk_user_id: tag, org_id: orgId, name: tag, budget_kes: 500, status: "draft" } })
      const invoice = await sent({ campaignId: campaign.id })
      await recordBillingPayment(invoice.id, { amountKes: 250.5, method: "bank", reference: "", paidOn: "2026-11-22", note: "" }, tag)
      const res = await checkout(invoice.id)
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body).toEqual({ authorizationUrl: expect.any(String), reference: expect.stringMatching(/^adm-pay-/), amountKes: 749.5 })
      expect(paystack.initialize).toHaveBeenCalledWith(
        expect.objectContaining({ amountKes: 749.5, metadata: { payment_reference: body.reference, org_id: orgId, campaign_id: null, billing_document_id: invoice.id } }),
      )
      expect(await prisma.payment.findUniqueOrThrow({ where: { reference: body.reference } })).toMatchObject({ billing_document_id: invoice.id, campaign_id: null })

      paystack.verify.mockResolvedValue(paidTx(body.reference, 749.5))
      await settlePayment(body.reference)
      expect(await prisma.campaign.findUniqueOrThrow({ where: { id: campaign.id } })).toMatchObject({ status: "draft", funded_at: null })
      expect(await doc(invoice.id)).toMatchObject({ paymentState: "paid", balanceKes: 0 })
    })

    it("refuses what can't be paid, and another organization's invoice doesn't exist", async () => {
      const refused = async (id: number, status: number) => expect((await checkout(id)).status).toBe(status)
      await refused((await sent({ orgId: otherOrgId })).id, 404)
      await refused((await sent({ orgId: null })).id, 404)
      await refused((await createBillingDocument(input(), tag)).id, 404) // a draft
      await refused((await sent({ kind: "quote" })).id, 409)
      const voided = await sent()
      await changeBillingStatus(voided.id, "void")
      await refused(voided.id, 409)
      const settled = await sent()
      await recordBillingPayment(settled.id, { amountKes: 1000, method: "bank", reference: "", paidOn: "2026-11-22", note: "" }, tag)
      await refused(settled.id, 409)
      const tiny = await sent({ lines: priced(2.99) })
      await refused(tiny.id, 409)
      expect(paystack.initialize).not.toHaveBeenCalled()
      await refused((await sent({ lines: priced(3) })).id, 200)
      expect(paystack.initialize).toHaveBeenCalledWith(expect.objectContaining({ amountKes: 3 }))
    })

    it("needs billing:write, the flag on, and payments not paused", async () => {
      const invoice = await sent()
      denied = ["billing:write"]
      expect((await checkout(invoice.id)).status).toBe(403)
      denied = []
      await setFlag(false)
      expect((await checkout(invoice.id)).status).toBe(409)
      await setFlag(true)
      paused = true
      expect((await checkout(invoice.id)).status).toBe(409)
      expect(paystack.initialize).not.toHaveBeenCalled()
    })

    it("never shares a payment page with a top-up, or another invoice, of the same amount", async () => {
      const topUp = async () => (await (await topUpRoute(request({ amountKes: 1000 }))).json()).reference
      const [a, b] = [await sent(), await sent()]
      paystack.verify.mockResolvedValue({ ...paidTx("x", 1000), status: "abandoned" })
      const first = await topUp()
      const forA = (await (await checkout(a.id)).json()).reference
      const forB = (await (await checkout(b.id)).json()).reference
      expect(new Set([first, forA, forB]).size).toBe(3)
      // Each one's own page is handed back. The invoices are newer, so the top-up must look past them.
      expect(await topUp()).toBe(first)
      expect((await (await checkout(a.id)).json()).reference).toBe(forA)
    })

    it("a second try after the money arrived, but before its webhook, doesn't charge again", async () => {
      const invoice = await sent()
      const { reference } = await (await checkout(invoice.id)).json()
      paystack.verify.mockResolvedValue(paidTx(reference, 1000))
      expect((await checkout(invoice.id)).status).toBe(409)
      expect(paystack.initialize).toHaveBeenCalledTimes(1)
      expect(await doc(invoice.id)).toMatchObject({ paymentState: "paid", paidKes: 1000 })
    })

    it("no answer from Paystack about an earlier page stops checkout", async () => {
      const invoice = await sent()
      // As if the server died between saving the payment and asking Paystack for a page.
      await prisma.payment.create({
        data: { org_id: orgId, billing_document_id: invoice.id, reference: `adm-pay-dead${++seq}`, amount_kes: 1000, created_by: "user_docpay" },
      })
      vi.spyOn(console, "error").mockImplementation(() => {})
      paystack.verify.mockRejectedValue(new TypeError("fetch failed"))
      expect((await checkout(invoice.id)).status).toBe(502)
      expect(paystack.initialize).not.toHaveBeenCalled()
    })

    it.each([
      [404, "Not Found", 200],
      [400, "Transaction reference not found", 200],
      [400, "Invalid request", 502],
      [401, "Invalid key", 502],
      [429, "Too many requests", 502],
      [500, "Server error", 502],
    ])("Paystack answering %i %s about an earlier page gives %i", async (status, message, expected) => {
      const invoice = await sent()
      await prisma.payment.create({
        data: { org_id: orgId, billing_document_id: invoice.id, reference: `adm-pay-dead${++seq}`, amount_kes: 1000, created_by: "user_docpay" },
      })
      vi.spyOn(console, "error").mockImplementation(() => {})
      paystack.verify.mockRejectedValue(new PaystackError(message, status, {}))
      expect((await checkout(invoice.id)).status).toBe(expected)
      expect(paystack.initialize).toHaveBeenCalledTimes(expected === 200 ? 1 : 0)
    })
  })

  describe("settling", () => {
    it("records the payment on the invoice once, and nothing in the wallet, with the flag off", async () => {
      const invoice = await sent()
      const { reference } = await (await checkout(invoice.id)).json()
      await setFlag(false)
      paystack.verify.mockResolvedValue(paidTx(reference, 1000, { channel: "card", paid_at: "2026-12-31T22:30:00.000Z" }))
      const results = await Promise.all([settlePayment(reference), settlePayment(reference)])
      expect(results.sort()).toEqual(["already_settled", "settled"])
      expect(await settlePayment(reference)).toBe("already_settled")

      const after = await doc(invoice.id)
      expect(after).toMatchObject({ paymentState: "paid", paidKes: 1000, balanceKes: 0, overpaidKes: 0 })
      // 31 Dec 22:30 UTC is already 1 January in Nairobi.
      expect(after.payments).toEqual([expect.objectContaining({ amountKes: 1000, method: "other", note: "Paid online by card", reference, online: true, paidOn: "2027-01-01" })])
      await expectNoWallet()
      const payment = await prisma.payment.findUniqueOrThrow({ where: { reference } })
      expect(payment).toMatchObject({ status: "success", wallet_transaction_id: null })
      expect(Number(payment.provider_fee_kes)).toBe(29)
      expect(notify.notifyPaymentReceived).not.toHaveBeenCalled()
      expect(notify.notifyDocumentPaid).toHaveBeenCalledTimes(1)
      expect(await refreshPayment(reference, orgId)).toMatchObject({
        status: "success", billingDocumentId: invoice.id, documentNumber: invoice.number, invoiceId: null, invoiceNumber: null, campaignId: null,
      })
      expect(await refreshPayment(reference, otherOrgId)).toBeNull()
    })

    it("the nightly check settles a payment whose webhook never came", async () => {
      const invoice = await sent()
      const { reference } = await (await checkout(invoice.id)).json()
      await prisma.payment.update({ where: { reference }, data: { created_at: new Date(Date.now() - 2 * 3_600_000) } })
      paystack.verify.mockImplementation(async (ref: string) => {
        if (ref !== reference) throw new Error("not this test's payment")
        return paidTx(reference, 1000)
      })
      vi.spyOn(console, "error").mockImplementation(() => {})
      expect((await reconcileStalePayments()).settled).toBe(1)
      expect((await doc(invoice.id)).paymentState).toBe("paid")
      await expectNoWallet()
    })

    it("money for an invoice voided while they paid is still recorded in full, and flagged", async () => {
      const invoice = await sent()
      const { reference } = await (await checkout(invoice.id)).json()
      await changeBillingStatus(invoice.id, "void")
      paystack.verify.mockResolvedValue(paidTx(reference, 1000))
      expect(await settlePayment(reference)).toBe("settled")
      expect(await doc(invoice.id)).toMatchObject({ status: "void", paidKes: 1000 })
      await expectNoWallet()
      expect(notify.notifyDocumentPaid).toHaveBeenCalledWith(expect.objectContaining({ document: expect.objectContaining({ status: "void", number: invoice.number }) }))
    })

    it("a bank payment recorded while the page was open leaves it overpaid, and flagged", async () => {
      const invoice = await sent()
      const { reference } = await (await checkout(invoice.id)).json()
      await recordBillingPayment(invoice.id, { amountKes: 1000, method: "bank", reference: "", paidOn: "2026-11-22", note: "" }, tag)
      paystack.verify.mockResolvedValue(paidTx(reference, 1000))
      expect(await settlePayment(reference)).toBe("settled")
      expect(await doc(invoice.id)).toMatchObject({ paidKes: 2000, balanceKes: 0, overpaidKes: 1000, paymentState: "paid" })
      await expectNoWallet()
      expect(notify.notifyDocumentPaid).toHaveBeenCalledWith(expect.objectContaining({ document: expect.objectContaining({ overpaidKes: 1000 }) }))
    })

    it("a wrong amount records nothing, and a declined payment says which invoice", async () => {
      const invoice = await sent()
      const { reference } = await (await checkout(invoice.id)).json()
      paystack.verify.mockResolvedValue(paidTx(reference, 999))
      expect(await settlePayment(reference)).toBe("amount_mismatch")
      expect((await doc(invoice.id)).paidKes).toBe(0)
      const second = await sent()
      const failed = (await (await checkout(second.id)).json()).reference
      paystack.verify.mockResolvedValue(paidTx(failed, 1000, { status: "failed" }))
      expect(await settlePayment(failed)).toBe("failed")
      expect(notify.notifyPaymentFailed).toHaveBeenCalledWith(expect.objectContaining({ documentNumber: second.number }))
    })
  })

  it("an invoice payment's status needs billing:read; campaigns:submit alone still sees other payments", async () => {
    const invoice = await sent()
    const { reference } = await (await checkout(invoice.id)).json()
    const other = `adm-pay-${String(++seq).padStart(12, "0")}`
    await prisma.payment.create({ data: { org_id: orgId, reference: other, amount_kes: 50, created_by: "user_docpay" } })
    const status = (ref: string) => statusRoute(new Request("http://localhost/x"), { params: Promise.resolve({ reference: ref }) })
    const allowed = await status(reference)
    expect(allowed.status).toBe(200)
    expect(await allowed.json()).toMatchObject({ amountKes: 1000, billingDocumentId: invoice.id, documentNumber: invoice.number })
    denied = ["billing:read"]
    const hidden = await status(reference)
    expect(hidden.status).toBe(404)
    expect(await hidden.json()).toEqual({ error: "Not found" })
    expect((await status(other)).status).toBe(200)
    denied = ["billing:read", "campaigns:submit"]
    expect((await status(reference)).status).toBe(403)
  })

  describe("refunds", () => {
    it("a wallet refund never goes back against an invoice payment", async () => {
      await payOnline((await sent()).id)
      await prisma.walletTransaction.create({
        data: { org_id: orgId, kind: "top_up", amount_kes: 1000, provider: "manual", description: tag, occurred_at: new Date() },
      })
      await expect(refundCredit({ orgId, amountKes: 500, reason: "unused", opsEmail: "o@x" })).rejects.toThrow(RangeError)
      expect(paystack.createRefund).not.toHaveBeenCalled()
      expect(await prisma.refund.count({ where: { org_id: orgId } })).toBe(0)
    })

    it("a dashboard refund reopens the invoice once, and one that fails closes it again", async () => {
      const invoice = await sent()
      const payment = await payOnline(invoice.id)
      await setFlag(false)
      const refund = dashboardRefund(400)
      paystack.listRefunds.mockResolvedValue([refund])
      await handleRefundEvent("refund.pending", { transaction_reference: payment.reference })
      await handleRefundEvent("refund.pending", { transaction_reference: payment.reference })
      expect(await doc(invoice.id)).toMatchObject({ paidKes: 600, balanceKes: 400, paymentState: "part_paid" })
      expect((await doc(invoice.id)).payments.find((p) => p.amountKes === -400)).toMatchObject({ online: true })
      expect(await prisma.refund.findFirstOrThrow({ where: { org_id: orgId } })).toMatchObject({ reference: `ps-refund-${refund.id}`, wallet_transaction_id: null })
      expect(notify.alertOpsFinance).toHaveBeenCalledTimes(1)

      paystack.listRefunds.mockResolvedValue([{ ...refund, status: "failed" }])
      await handleRefundEvent("refund.failed", { transaction_reference: payment.reference })
      await handleRefundEvent("refund.failed", { transaction_reference: payment.reference })
      expect(await doc(invoice.id)).toMatchObject({ paidKes: 1000, balanceKes: 0, paymentState: "paid" })
      await expectNoWallet()
    })

    it("a failed refund that was never taken off the invoice adds nothing to it", async () => {
      const invoice = await sent()
      const payment = await payOnline(invoice.id)
      const refund = dashboardRefund(400, { status: "failed" })
      await prisma.refund.create({
        data: { payment_id: payment.id, org_id: orgId, amount_kes: 400, status: "processing", reference: `ps-refund-${refund.id}`, provider_refund_id: String(refund.id), reason: tag, created_by_email: tag },
      })
      await applyPaystackRefunds(payment, [refund])
      expect((await prisma.refund.findFirstOrThrow({ where: { org_id: orgId } })).status).toBe("failed")
      expect((await doc(invoice.id)).paidKes).toBe(1000)
      await expectNoWallet()
    })
  })

  describe("disputes", () => {
    let disputeId = 0
    beforeEach(() => void (disputeId = ++seq))
    const tell = async (reference: string, over: object) => {
      paystack.get.mockResolvedValue({ id: disputeId, transaction: { reference, amount: 100000 }, ...over })
      await handleDisputeEvent("charge.dispute.x", { id: disputeId })
      await handleDisputeEvent("charge.dispute.x", { id: disputeId }) // Paystack repeats itself
    }

    it("comes off the invoice while open, goes back if won, and follows a reopened one settled for less", async () => {
      const invoice = await sent()
      const payment = await payOnline(invoice.id)
      await setFlag(false)
      await tell(payment.reference, { status: "awaiting-merchant-feedback" })
      expect(await doc(invoice.id)).toMatchObject({ paidKes: 0, balanceKes: 1000, paymentState: "unpaid" })
      // The refund that pays out a chargeback is the same money.
      vi.spyOn(console, "warn").mockImplementation(() => {})
      await applyPaystackRefunds(payment, [dashboardRefund(1000)])
      expect((await doc(invoice.id)).paidKes).toBe(0)

      await tell(payment.reference, { status: "resolved", resolution: "declined" })
      expect(await doc(invoice.id)).toMatchObject({ paidKes: 1000, paymentState: "paid" })
      await tell(payment.reference, { status: "awaiting-merchant-feedback" })
      expect((await doc(invoice.id)).paidKes).toBe(0)
      await tell(payment.reference, { status: "resolved", resolution: "merchant-accepted", refund_amount: 30000 })
      expect((await doc(invoice.id)).paidKes).toBe(700)
      expect(notify.alertOpsFinance).toHaveBeenCalledTimes(4)
      const told = vi.mocked(notify.alertOpsFinance).mock.calls.map((c) => `${c[0].title} ${c[0].body}`).join(" ")
      expect(told).toContain(invoice.number)
      expect(told).not.toMatch(/org's balance/)
      await expectNoWallet()
    })

    it("doesn't take back what was already refunded", async () => {
      const invoice = await sent()
      const payment = await payOnline(invoice.id)
      await applyPaystackRefunds(payment, [dashboardRefund(400, { status: "processed" })])
      await tell(payment.reference, { status: "awaiting-merchant-feedback" })
      expect((await doc(invoice.id)).paidKes).toBe(0)
      await expectNoWallet()
    })
  })

  it("finance counts invoice money in and out, its fee apart, and not as an unseen ledger row", async () => {
    const before = await queryFinanceOverview(opsDb(), "30d")
    const unseen = await countUnseenPayments(opsDb())
    const payment = await payOnline((await sent()).id)
    await applyPaystackRefunds(payment, [dashboardRefund(400, { status: "processed" })])
    const after = await queryFinanceOverview(opsDb(), "30d")
    const month = nairobiDay(new Date()).slice(0, 7)
    const flow = (o: typeof after) => o.moneyInOut.find((r) => r.period === month) ?? { inKes: 0, outKes: 0 }
    const trend = (o: typeof after) => o.trend.points.reduce((sum, p) => sum + p.moneyIn, 0)
    expect(after.moneyIn.current - before.moneyIn.current).toBeCloseTo(1000)
    expect(trend(after) - trend(before)).toBeCloseTo(1000)
    expect(flow(after).inKes - flow(before).inKes).toBeCloseTo(1000)
    expect(flow(after).outKes - flow(before).outKes).toBeCloseTo(400)
    expect(after.revenue.current).toBe(before.revenue.current)
    expect(after.netMarginKes).toBe(before.netMarginKes)
    // The fee is a figure of its own, not part of the other fees.
    expect(after.feesKes).toBe(before.feesKes)
    expect(after.invoiceFeesKes - before.invoiceFeesKes).toBeCloseTo(29)
    expect(after.fundsHeldKes).toBe(before.fundsHeldKes)
    expect(await countUnseenPayments(opsDb())).toBe(unseen)
  })

  describe("answering a quote", () => {
    const quote = (over: Partial<BillingDocumentInput> = {}) => sent({ kind: "quote", ...over })

    it("accepts once, and the reply carries no staff detail", async () => {
      const q = await quote()
      const res = await decide(q.id, { decision: "accepted" })
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body).toMatchObject({ id: q.id, status: "accepted", decidedAt: expect.any(String), declineReason: null })
      for (const key of ["decidedBy", "payments", "seller", "customer"]) expect(body).not.toHaveProperty(key)
      expect(await prisma.billingDocument.findUniqueOrThrow({ where: { id: q.id } })).toMatchObject({ decided_by: "user_docpay" })
      expect((await decide(q.id, { decision: "declined" })).status).toBe(409)
      expect(notify.notifyQuoteAnswered).toHaveBeenCalledTimes(1)
      const { items } = await (await listRoute()).json()
      expect(items.find((i: { id: number }) => i.id === q.id)).toMatchObject({ decidedAt: expect.any(String) })
      expect(JSON.stringify(items)).not.toContain("decidedBy")
    })

    it("declines with a reason; two answers at once give one winner", async () => {
      const q = await quote()
      const results = await Promise.all([decide(q.id, { decision: "declined", reason: " Too dear " }), decide(q.id, { decision: "accepted" })])
      expect(results.map((r) => r.status).sort()).toEqual([200, 409])
      const other = await quote()
      expect(await (await decide(other.id, { decision: "declined", reason: " Too dear " })).json()).toMatchObject({ status: "declined", declineReason: "Too dear" })
    })

    it("refuses an expired quote but takes one on its last day", async () => {
      const today = nairobiDay(new Date())
      const yesterday = nairobiDay(new Date(Date.now() - 86_400_000))
      const expired = await quote({ dueDate: yesterday })
      expect((await decide(expired.id, { decision: "accepted" })).status).toBe(409)
      expect((await doc(expired.id)).status).toBe("sent")
      expect((await decide((await quote({ dueDate: today })).id, { decision: "accepted" })).status).toBe(200)
    })

    it("is 404 for another organization's quote or a draft, 409 for an invoice, 403 without billing:write", async () => {
      expect((await decide((await quote({ orgId: otherOrgId })).id, { decision: "accepted" })).status).toBe(404)
      const draft = await createBillingDocument(input({ kind: "quote" }), tag)
      expect((await decide(draft.id, { decision: "accepted" })).status).toBe(404)
      expect((await decide((await sent()).id, { decision: "accepted" })).status).toBe(409)
      denied = ["billing:write"]
      expect((await decide((await quote()).id, { decision: "accepted" })).status).toBe(403)
    })

    it("can't be declined once ops made an invoice from it", async () => {
      const q = await quote()
      const invoice = await convertQuoteToInvoice(q.id, tag)
      expect(invoice).toMatchObject({ kind: "invoice" })
      expect((await decide(q.id, { decision: "declined" })).status).toBe(409)
    })

    it("records who in ops answered for them", async () => {
      const q = await quote()
      await changeBillingStatus(q.id, "accept", "ops@admobihq.com")
      expect(await doc(q.id)).toMatchObject({ status: "accepted", decidedBy: "ops@admobihq.com", decidedAt: expect.any(String) })
    })
  })
})
