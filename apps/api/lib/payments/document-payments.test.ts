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
const paystack = { initialize: vi.fn(), verify: vi.fn(), createRefund: vi.fn(), listRefunds: vi.fn(), get: vi.fn(), page: vi.fn() }
vi.mock("@/lib/payments/paystack", async () => ({
  ...(await vi.importActual<typeof import("@/lib/payments/paystack")>("@/lib/payments/paystack")),
  initializeTransaction: (...a: unknown[]) => paystack.initialize(...a),
  verifyTransaction: (...a: unknown[]) => paystack.verify(...a),
  createRefund: (...a: unknown[]) => paystack.createRefund(...a),
  listRefunds: (...a: unknown[]) => paystack.listRefunds(...a),
  paystackGet: (...a: unknown[]) => paystack.get(...a),
  paystackPage: (...a: unknown[]) => paystack.page(...a),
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
import { recheckClosedPayments, reconcileStalePayments, runFinanceDaily } from "./finance-daily"
import * as notify from "./money-notify"
import { PaystackError } from "./paystack"
import { handleRefundEvent, reconcileRefunds, refundCredit } from "./refunds"
import { settlePayment } from "./settle-payment"
import { refreshPayment, startCheckout } from "./start-checkout"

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
  /** Paystack now lists these refunds on the payment, and says so. */
  const listRefunds = async (payment: { reference: string }, items: ReturnType<typeof dashboardRefund>[]) => {
    paystack.listRefunds.mockResolvedValue(items)
    await handleRefundEvent("refund.x", { transaction_reference: payment.reference })
  }
  const doc = async (id: number) => (await getBillingDocument(id))!
  const expectNoWallet = async () => {
    expect(await prisma.walletTransaction.count({ where: { org_id: orgId } })).toBe(0)
    expect(await prisma.invoice.count({ where: { org_id: orgId } })).toBe(0)
  }

  const clean = async () => {
    const mine = { org_id: { in: [orgId, otherOrgId] } }
    await prisma.billingDocumentPayment.deleteMany({ where: { document: { reference: tag } } })
    await prisma.refund.deleteMany({ where: mine })
    await prisma.auditEvent.deleteMany({ where: mine })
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
    paystack.listRefunds.mockReset().mockResolvedValue([])
    // A payment's list of disputes is empty: the one a webhook names, or that we hold money for, is read by its id.
    paystack.get.mockReset()
    paystack.page.mockReset().mockResolvedValue({ data: [], meta: {} })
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
        data: { org_id: orgId, billing_document_id: invoice.id, reference: `adm-pay-dead${++seq}`, amount_kes: 1000, created_by: "user_docpay", created_at: new Date(Date.now() - 3 * 60_000) },
      })
      vi.spyOn(console, "error").mockImplementation(() => {})
      paystack.verify.mockRejectedValue(new PaystackError(message, status, {}))
      expect((await checkout(invoice.id)).status).toBe(expected)
      expect(paystack.initialize).toHaveBeenCalledTimes(expected === 200 ? 1 : 0)
    })

    it.each(["failed", "abandoned"])("asks again about an earlier page that we closed as %s, and never charges twice", async (status) => {
      const invoice = await sent()
      const { reference } = await (await checkout(invoice.id)).json()
      await prisma.payment.update({ where: { reference }, data: { created_at: new Date(Date.now() - 3_600_000) } })
      paystack.verify.mockResolvedValue(paidTx(reference, 1000, { status }))
      expect(await settlePayment(reference)).toBe(status)
      // They went back to that page and paid. The webhook hasn't come yet.
      paystack.verify.mockResolvedValue(paidTx(reference, 1000))
      expect((await checkout(invoice.id)).status).toBe(409)
      expect(paystack.initialize).toHaveBeenCalledTimes(1)
      expect(await doc(invoice.id)).toMatchObject({ paymentState: "paid", paidKes: 1000 })
    })

    it.each(["ongoing", "pending", "processing", "queued"])("opens no second page while a charge is %s", async (status) => {
      const invoice = await sent()
      const { reference } = await (await checkout(invoice.id)).json()
      paystack.verify.mockResolvedValue(paidTx(reference, 1000, { status }))
      const res = await checkout(invoice.id)
      expect(res.status).toBe(409)
      expect((await res.json()).error).toMatch(/still going through/)
      expect(paystack.initialize).toHaveBeenCalledTimes(1)
    })

    it("opens no second page after one was paid in another currency, now or later", async () => {
      const invoice = await sent()
      const { reference } = await (await checkout(invoice.id)).json()
      paystack.verify.mockResolvedValue(paidTx(reference, 1000, { currency: "USD" }))
      for (let i = 0; i < 2; i++) {
        const res = await checkout(invoice.id)
        expect(res.status).toBe(409)
        expect((await res.json()).error).toMatch(/checking an earlier payment/)
      }
      expect(paystack.initialize).toHaveBeenCalledTimes(1)
      expect((await doc(invoice.id)).paidKes).toBe(0)
    })

    it("after a payment of less than was asked, asks only for the rest", async () => {
      const invoice = await sent()
      const { reference } = await (await checkout(invoice.id)).json()
      paystack.verify.mockResolvedValue(paidTx(reference, 900))
      expect((await checkout(invoice.id)).status).toBe(200)
      expect(paystack.initialize).toHaveBeenLastCalledWith(expect.objectContaining({ amountKes: 100 }))
    })

    it("paying again doesn't say that the earlier page failed", async () => {
      const invoice = await sent()
      const { reference } = await (await checkout(invoice.id)).json()
      paystack.verify.mockResolvedValue(paidTx(reference, 1000, { status: "failed" }))
      expect((await checkout(invoice.id)).status).toBe(200)
      expect(paystack.initialize).toHaveBeenCalledTimes(2)
      expect(notify.notifyPaymentFailed).not.toHaveBeenCalled()
    })

    it("a double click opens one page, and nothing is locked while Paystack answers", async () => {
      const invoice = await sent()
      paystack.verify.mockRejectedValue(new PaystackError("Transaction reference not found", 404, {}))
      let answer = () => {}
      const waiting = new Promise<void>((resolve) => (answer = resolve))
      paystack.initialize.mockImplementation(async () => {
        await prisma.$queryRaw`SELECT id FROM billing_documents WHERE id = ${invoice.id} FOR UPDATE NOWAIT`
        await waiting
        return { authorizationUrl: "https://checkout.paystack.com/one", accessCode: "abc" }
      })
      const clicks = [checkout(invoice.id), checkout(invoice.id)]
      const second = await Promise.race(clicks)
      expect(second.status).toBe(409)
      expect((await second.json()).error).toMatch(/already opening/)
      answer()
      expect((await Promise.all(clicks)).map((r) => r.status).sort()).toEqual([200, 409])
      expect(paystack.initialize).toHaveBeenCalledTimes(1)
      expect(await prisma.payment.count({ where: { billing_document_id: invoice.id } })).toBe(1)
    })

    it("a page that never finished opening stops paying for two minutes only", async () => {
      const invoice = await sent()
      const reference = `adm-pay-dead${++seq}`
      await prisma.payment.create({ data: { org_id: orgId, billing_document_id: invoice.id, reference, amount_kes: 1000, created_by: "user_docpay" } })
      paystack.verify.mockRejectedValue(new PaystackError("Transaction reference not found", 404, {}))
      expect((await checkout(invoice.id)).status).toBe(409)
      await prisma.payment.update({ where: { reference }, data: { created_at: new Date(Date.now() - 2.1 * 60_000) } })
      expect((await checkout(invoice.id)).status).toBe(200)
    })

    it.each(["void", "pay"] as const)("an invoice that ops %ss while we ask Paystack gets no page", async (action) => {
      const invoice = await sent()
      const { reference } = await (await checkout(invoice.id)).json()
      paystack.verify.mockImplementation(async () => {
        if (action === "void") await changeBillingStatus(invoice.id, "void")
        else await recordBillingPayment(invoice.id, { amountKes: 1000, method: "bank", reference: "", paidOn: "2026-11-22", note: "" }, tag)
        return paidTx(reference, 1000, { status: "failed" })
      })
      expect((await checkout(invoice.id)).status).toBe(409)
      expect(paystack.initialize).toHaveBeenCalledTimes(1)
    })

    it("startCheckout checks the invoice itself under the lock", async () => {
      const invoice = await sent()
      const start = (amountKes: number) => startCheckout({ orgId, campaignId: null, billingDocumentId: invoice.id, amountKes, userId: "user_docpay", email: "payer@x.co" })
      await expect(start(999)).rejects.toThrow(/just changed/)
      await changeBillingStatus(invoice.id, "void")
      await expect(start(1000)).rejects.toThrow(/cancelled/)
      expect(paystack.initialize).not.toHaveBeenCalled()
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

    it("another amount in KES is recorded as received, and ops is told", async () => {
      const invoice = await sent({ lines: priced(749.5) })
      const { reference } = await (await checkout(invoice.id)).json()
      paystack.verify.mockResolvedValue(paidTx(reference, 750))
      expect(await settlePayment(reference)).toBe("settled")
      expect(await settlePayment(reference)).toBe("already_settled")
      expect(await doc(invoice.id)).toMatchObject({ paidKes: 750, balanceKes: 0, overpaidKes: 0.5 })
      const payment = await prisma.payment.findUniqueOrThrow({ where: { reference } })
      expect([payment.status, Number(payment.amount_kes)]).toEqual(["success", 750])
      expect(notify.notifyDocumentPaid).toHaveBeenCalledWith(expect.objectContaining({ amountKes: 750 }))
      const told = vi.mocked(notify.alertOpsFinance).mock.calls.map((c) => `${c[0].title} ${c[0].body}`)
      expect(told).toEqual([expect.stringContaining(invoice.number)])
      expect(told[0]).toContain("749.5")
      await expectNoWallet()
    })

    it("another currency records nothing, and a declined payment says which invoice", async () => {
      const invoice = await sent()
      const { reference } = await (await checkout(invoice.id)).json()
      paystack.verify.mockResolvedValue(paidTx(reference, 8, { currency: "USD" }))
      expect(await settlePayment(reference)).toBe("amount_mismatch")
      expect((await prisma.payment.findUniqueOrThrow({ where: { reference } })).failure_reason).toBe("Paystack reported 800 USD, expected 100000 KES")
      expect((await doc(invoice.id)).paidKes).toBe(0)
      const second = await sent()
      const failed = (await (await checkout(second.id)).json()).reference
      paystack.verify.mockResolvedValue(paidTx(failed, 1000, { status: "failed" }))
      expect(await settlePayment(failed)).toBe("failed")
      expect(notify.notifyPaymentFailed).toHaveBeenCalledWith(expect.objectContaining({ documentNumber: second.number }))
    })
  })

  describe("the nightly check", () => {
    /** Paystack answers for these payments only; the shared test database has others. */
    const answers = (txs: ReturnType<typeof paidTx>[]) => {
      vi.spyOn(console, "error").mockImplementation(() => {})
      paystack.verify.mockImplementation(async (ref: string) => {
        const tx = txs.find((t) => t.reference === ref)
        if (!tx) throw new Error("not this test's payment")
        return tx
      })
    }
    const closed = (reference: string, over: object) =>
      prisma.payment.create({ data: { org_id: orgId, reference, amount_kes: 1000, created_by: "user_docpay", created_at: new Date(Date.now() - 86_400_000), ...over } })

    it("finds money on payments we had closed in the last days, a top-up too", async () => {
      const invoice = await sent()
      const [a, b, old] = [++seq, ++seq, ++seq].map((n) => `adm-pay-n${n}`)
      await closed(a!, { status: "abandoned", billing_document_id: invoice.id })
      await closed(b!, { status: "failed" })
      await closed(old!, { status: "failed", created_at: new Date(Date.now() - 30 * 86_400_000) })
      answers([a, b, old].map((ref) => paidTx(ref!, 1000)))
      expect((await recheckClosedPayments()).settled).toBe(2)
      expect((await doc(invoice.id)).paidKes).toBe(1000)
      expect(await prisma.walletTransaction.count({ where: { org_id: orgId, reference: b } })).toBe(1)
      expect(await prisma.payment.findUniqueOrThrow({ where: { reference: old } })).toMatchObject({ status: "failed" })
    })

    it("says nothing when a closed payment is still unpaid, even if Paystack now words it another way", async () => {
      const reference = `adm-pay-n${++seq}`
      await closed(reference, { status: "failed" })
      answers([paidTx(reference, 1000, { status: "abandoned" })])
      await recheckClosedPayments()
      expect(notify.notifyPaymentFailed).not.toHaveBeenCalled()
      expect(await prisma.payment.findUniqueOrThrow({ where: { reference } })).toMatchObject({ status: "failed" })
    })

    it("asks about closed payments after every other step, and stops when its time is up", async () => {
      const reference = `adm-pay-n${++seq}`
      await closed(reference, { status: "failed" })
      answers([paidTx(reference, 1000)])
      expect((await recheckClosedPayments(Date.now() - 1)).settled).toBe(0)
      expect(paystack.verify).not.toHaveBeenCalled()

      await runFinanceDaily()
      const asked = paystack.verify.mock.calls.findIndex((c) => c[0] === reference)
      expect(paystack.verify.mock.invocationCallOrder[asked]).toBeGreaterThan(Math.max(...paystack.page.mock.invocationCallOrder))
      expect(await prisma.payment.findUniqueOrThrow({ where: { reference } })).toMatchObject({ status: "success" })
    })

    it("picks up a refund whose webhook came before the payment settled", async () => {
      const invoice = await sent()
      const { reference } = await (await checkout(invoice.id)).json()
      await prisma.payment.update({ where: { reference }, data: { created_at: new Date(Date.now() - 2 * 3_600_000) } })
      const tx = paidTx(reference, 1000)
      const refund = dashboardRefund(400, { status: "processed", transaction: tx.id })
      answers([tx])
      paystack.listRefunds.mockResolvedValue([refund])
      vi.spyOn(console, "warn").mockImplementation(() => {})
      await handleRefundEvent("refund.processed", { transaction_reference: reference })
      expect((await doc(invoice.id)).paidKes).toBe(0)
      await reconcileStalePayments()
      expect(await reconcileRefunds()).toEqual({ imported: 1 })
      expect((await doc(invoice.id)).paidKes).toBe(600)
    })

    it.each([[true, "initiated"], [false, "initiated"], [true, "failed"]])(
      "closes a payment first seen as reversed (invoice: %s, %s before) and tells ops once",
      async (forInvoice, status) => {
        const invoice = await sent()
        const reference = `adm-pay-n${++seq}`
        await closed(reference, { status, billing_document_id: forInvoice ? invoice.id : null })
        answers([paidTx(reference, 1000, { status: "reversed" })])
        const check = status === "failed" ? recheckClosedPayments : reconcileStalePayments
        expect((await check()).reversed).toBe(1)
        await recheckClosedPayments()
        expect(await prisma.payment.findUniqueOrThrow({ where: { reference } })).toMatchObject({ status: "failed", failure_reason: expect.stringContaining("reversed") })
        const told = vi.mocked(notify.alertOpsFinance).mock.calls.map((c) => `${c[0].title} ${c[0].body}`)
        expect(told).toEqual([expect.stringContaining(reference)])
        if (forInvoice) expect(told[0]).toContain(invoice.number)
        expect(notify.notifyPaymentFailed).not.toHaveBeenCalled()
        expect((await doc(invoice.id)).paidKes).toBe(0)
        await expectNoWallet()
      },
    )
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
      expect(notify.notifyRefundUpdate).toHaveBeenCalledWith(expect.objectContaining({ stage: "sent", document: expect.objectContaining({ number: invoice.number, balanceKes: 400 }) }))
      expect(notify.notifyRefundUpdate).toHaveBeenCalledWith(expect.objectContaining({ stage: "delayed", document: expect.objectContaining({ number: invoice.number, balanceKes: 0 }) }))
      await expectNoWallet()
    })

    it("a failed refund that was never taken off the invoice adds nothing to it", async () => {
      const invoice = await sent()
      const payment = await payOnline(invoice.id)
      const refund = dashboardRefund(400, { status: "failed" })
      await prisma.refund.create({
        data: { payment_id: payment.id, org_id: orgId, amount_kes: 400, status: "processing", reference: `ps-refund-${refund.id}`, provider_refund_id: String(refund.id), reason: tag, created_by_email: tag },
      })
      await listRefunds(payment, [refund])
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
      const payout = dashboardRefund(1000)
      await listRefunds(payment, [payout])
      expect((await doc(invoice.id)).paidKes).toBe(0)

      // We win, and Paystack calls that refund off. Had it gone through, it would come off now.
      paystack.listRefunds.mockResolvedValue([{ ...payout, status: "failed" }])
      await tell(payment.reference, { status: "resolved", resolution: "declined" })
      expect(await doc(invoice.id)).toMatchObject({ paidKes: 1000, paymentState: "paid" })
      await tell(payment.reference, { status: "awaiting-merchant-feedback" })
      expect((await doc(invoice.id)).paidKes).toBe(0)
      await tell(payment.reference, { status: "resolved", resolution: "merchant-accepted", refund_amount: 30000 })
      expect((await doc(invoice.id)).paidKes).toBe(700)
      // Four for the dispute, one for the refund that wasn't taken off a second time.
      expect(notify.alertOpsFinance).toHaveBeenCalledTimes(5)
      const told = vi.mocked(notify.alertOpsFinance).mock.calls.map((c) => `${c[0].title} ${c[0].body}`).join(" ")
      expect(told).toContain(invoice.number)
      expect(told).not.toMatch(/org's balance/)
      await expectNoWallet()
    })

    it("doesn't take back what was already refunded", async () => {
      const invoice = await sent()
      const payment = await payOnline(invoice.id)
      await listRefunds(payment, [dashboardRefund(400, { status: "processed" })])
      await tell(payment.reference, { status: "awaiting-merchant-feedback" })
      expect((await doc(invoice.id)).paidKes).toBe(0)
      await expectNoWallet()
    })
  })

  describe("disputes and refunds on the same payment", () => {
    beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => {}))
    const lost = (kes: number) => ({ status: "resolved", resolution: "merchant-accepted", refund_amount: kes * 100 })
    const open = { status: "awaiting-merchant-feedback" }
    const disputes = new Map<string, object>()
    const tell = async (id: number, reference: string, over: object) => {
      disputes.set(`/dispute/${id}`, { id, transaction: { reference, amount: 100000 }, ...over })
      paystack.get.mockImplementation(async (path: string) => disputes.get(path))
      await handleDisputeEvent("charge.dispute.x", { id })
      await handleDisputeEvent("charge.dispute.x", { id })
    }
    const refunds = async (payment: Awaited<ReturnType<typeof payOnline>>, items: ReturnType<typeof dashboardRefund>[]) => {
      await listRefunds(payment, items)
      await listRefunds(payment, items)
    }
    const paidKes = async (id: number) => (await doc(id)).paidKes
    const alerts = (match: string) => vi.mocked(notify.alertOpsFinance).mock.calls.map((c) => `${c[0].title} ${c[0].body}`).filter((text) => text.includes(match))
    const start = async () => {
      const invoice = await sent()
      return { invoice, payment: await payOnline(invoice.id) }
    }

    it("two disputes on one payment take it off once, and checkout asks for no more than the invoice", async () => {
      const { invoice, payment } = await start()
      const [a, b] = [++seq, ++seq]
      await tell(a, payment.reference, open)
      await tell(b, payment.reference, open)
      expect(await paidKes(invoice.id)).toBe(0)
      await handleDisputeEvent("charge.dispute.create", { id: b })
      expect(alerts("Another chargeback")).toHaveLength(1)
      paystack.initialize.mockClear()
      expect((await checkout(invoice.id)).status).toBe(200)
      expect(paystack.initialize).toHaveBeenCalledWith(expect.objectContaining({ amountKes: 1000 }))
      // Once the first is won, the second holds the money.
      await tell(a, payment.reference, { status: "resolved", resolution: "declined" })
      await tell(b, payment.reference, open)
      expect(await paidKes(invoice.id)).toBe(0)
    })

    it("a dispute reopened after the payment was refunded takes nothing more", async () => {
      const { invoice, payment } = await start()
      const id = ++seq
      await tell(id, payment.reference, open)
      await tell(id, payment.reference, { status: "resolved", resolution: "declined" })
      await refunds(payment, [dashboardRefund(1000, { status: "processed" })])
      await tell(id, payment.reference, open)
      expect(await paidKes(invoice.id)).toBe(0)
    })

    it("checkout never charges more than the invoice, whatever its payments add up to", async () => {
      const invoice = await sent()
      await prisma.billingDocumentPayment.create({ data: { document_id: invoice.id, amount_kes: -500, method: "other", paid_on: new Date("2026-12-01"), created_by: tag } })
      expect((await checkout(invoice.id)).status).toBe(200)
      expect(paystack.initialize).toHaveBeenCalledWith(expect.objectContaining({ amountKes: 1000 }))
    })

    it("a dispute is worked out again after a refund failed", async () => {
      const { invoice, payment } = await start()
      const refund = dashboardRefund(400)
      const id = ++seq
      await refunds(payment, [refund])
      await tell(id, payment.reference, open)
      await refunds(payment, [{ ...refund, status: "failed" }])
      await tell(id, payment.reference, lost(1000))
      expect(await paidKes(invoice.id)).toBe(0)
    })

    it("a dispute for part of the payment keeps its amount when Paystack later names none", async () => {
      const { invoice, payment } = await start()
      const id = ++seq
      await tell(id, payment.reference, { ...open, refund_amount: 30000 })
      await tell(id, payment.reference, { ...open, refund_amount: null })
      expect(await paidKes(invoice.id)).toBe(700)
      await tell(id, payment.reference, { status: "resolved", resolution: "merchant-accepted", refund_amount: null })
      expect(await paidKes(invoice.id)).toBe(700)
    })

    it("a separate refund after a lost dispute is taken off too", async () => {
      const { invoice, payment } = await start()
      await tell(++seq, payment.reference, lost(300))
      await refunds(payment, [dashboardRefund(700, { status: "processed" })])
      expect(await paidKes(invoice.id)).toBe(0)
      expect(alerts("Check this refund")).toHaveLength(0)
    })

    it("only one refund can be the dispute's own, and that one needs no check", async () => {
      const { invoice, payment } = await start()
      await tell(++seq, payment.reference, lost(300))
      const payout = dashboardRefund(300, { status: "processed" })
      await refunds(payment, [payout])
      expect(await paidKes(invoice.id)).toBe(700)
      await refunds(payment, [dashboardRefund(300, { status: "processed" }), payout])
      expect(await paidKes(invoice.id)).toBe(400)
      expect(alerts("Check this refund")).toHaveLength(0)
    })

    it("a refund partly covered by a dispute is completed when the dispute is won, and undone if it fails", async () => {
      const { invoice, payment } = await start()
      const id = ++seq
      await tell(id, payment.reference, { ...open, refund_amount: 30000 })
      const refund = dashboardRefund(1000)
      await refunds(payment, [refund])
      expect(await paidKes(invoice.id)).toBe(0)
      expect(Number((await prisma.refund.findFirstOrThrow({ where: { org_id: orgId } })).amount_kes)).toBe(700)
      expect(alerts("Check this refund")).toHaveLength(1)
      await tell(id, payment.reference, { status: "resolved", resolution: "declined" })
      await refunds(payment, [refund])
      expect(await paidKes(invoice.id)).toBe(0)
      await refunds(payment, [{ ...refund, status: "failed" }])
      expect(await paidKes(invoice.id)).toBe(1000)
      await expectNoWallet()
    })

    it("a dispute of another amount than an earlier refund comes off in full, and ops is asked to check", async () => {
      const { invoice, payment } = await start()
      await refunds(payment, [dashboardRefund(300, { status: "processed" })])
      await tell(++seq, payment.reference, lost(400))
      expect(await paidKes(invoice.id)).toBe(300)
      expect(alerts("already refunded")).toHaveLength(1)
    })

    it.each([["processed", "failed"], ["failed", "processed"]])("a refund that was %s and is now %s only alerts ops, once", async (first, then) => {
      const { invoice, payment } = await start()
      const refund = dashboardRefund(400)
      await refunds(payment, [refund])
      await refunds(payment, [{ ...refund, status: first }])
      const before = await paidKes(invoice.id)
      vi.mocked(notify.alertOpsFinance).mockClear()
      await refunds(payment, [{ ...refund, status: then }])
      expect(await paidKes(invoice.id)).toBe(before)
      expect(alerts(payment.reference)).toHaveLength(1)
      expect(alerts(payment.reference)[0]).toContain(invoice.number)
    })
  })

  it("finance counts invoice money in and out, its fee apart, and not as an unseen ledger row", async () => {
    const before = await queryFinanceOverview(opsDb(), "30d")
    const unseen = await countUnseenPayments(opsDb())
    const payment = await payOnline((await sent()).id)
    await listRefunds(payment, [dashboardRefund(400, { status: "processed" })])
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

  it("finance puts a failed refund's reversal in the month of the refund", async () => {
    const payment = await payOnline((await sent()).id)
    const refund = dashboardRefund(400)
    await listRefunds(payment, [refund])
    await prisma.billingDocumentPayment.updateMany({ where: { provider_ref: `ps-refund-${refund.id}` }, data: { paid_on: new Date("2026-02-10") } })
    const out = async () => Object.fromEntries((await queryFinanceOverview(opsDb(), "all")).moneyInOut.map((r) => [r.period, r.outKes]))
    const month = nairobiDay(new Date()).slice(0, 7)
    const before = await out()
    await listRefunds(payment, [{ ...refund, status: "failed" }])
    const after = await out()
    expect(before["2026-02"]! - (after["2026-02"] ?? 0)).toBeCloseTo(400)
    expect(after[month] ?? 0).toBeCloseTo(before[month] ?? 0)
  })

  it("the all-time chart starts with the first invoice money, and tool costs still with the first wallet day", async () => {
    const before = await queryFinanceOverview(opsDb(), "all")
    const payment = await payOnline((await sent()).id)
    await prisma.billingDocumentPayment.updateMany({ where: { payment_id: payment.id }, data: { paid_on: new Date("2021-03-04") } })
    const after = await queryFinanceOverview(opsDb(), "all")
    expect(after.trend.points[0]!.day.slice(0, 7)).toBe("2021-03")
    expect(after.trend.points.reduce((sum, p) => sum + p.moneyIn, 0)).toBeCloseTo(after.moneyIn.current)
    expect(after.toolCostsKes).toBe(before.toolCostsKes)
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
      const other = await quote()
      const { items } = await (await listRoute()).json()
      expect(items.find((i: { id: number }) => i.id === q.id)).toMatchObject({ status: "sent", converted: true })
      expect(items.find((i: { id: number }) => i.id === other.id)).toMatchObject({ converted: false })
      expect(await (await decide(other.id, { decision: "accepted" })).json()).toMatchObject({ converted: false })
      expect((await decide(q.id, { decision: "declined" })).status).toBe(409)
    })

    it("records who in ops answered for them", async () => {
      const q = await quote()
      await changeBillingStatus(q.id, "accept", "ops@admobihq.com")
      expect(await doc(q.id)).toMatchObject({ status: "accepted", decidedBy: "ops@admobihq.com", decidedAt: expect.any(String) })
    })
  })
})
