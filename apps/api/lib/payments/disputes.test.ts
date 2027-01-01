import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"

let dispute: Record<string, unknown> = {}
let disputeList: Record<string, unknown>[] = []
let refundList: unknown[] = []
vi.mock("@/lib/payments/paystack", async () => ({
  ...(await vi.importActual<typeof import("@/lib/payments/paystack")>("@/lib/payments/paystack")),
  paystackGet: vi.fn(async (path: string) => disputeList.find((d) => path === `/dispute/${d.id}`) ?? dispute),
  // Only the nightly list: a payment's own list is empty here, so the dispute a webhook names, or that we hold money for, is read by its id.
  paystackPage: vi.fn(async (path: string) => ({ data: path.includes("transaction=") ? [] : disputeList, meta: {} })),
  listRefunds: vi.fn(async () => refundList),
  verifyTransaction: vi.fn(async () => ({ id: 1 })),
}))
const alertOpsFinance = vi.fn()
vi.mock("@/lib/payments/money-notify", () => ({
  alertOpsFinance: (...a: unknown[]) => alertOpsFinance(...a),
  notifyRefundUpdate: vi.fn(),
}))

import { handleDisputeEvent, reconcileDisputes } from "./disputes"
import { handleRefundEvent } from "./refunds"

const databaseUrl = testDatabaseUrl()

describe.skipIf(!databaseUrl)("chargebacks", { timeout: 60_000 }, () => {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
  const tag = `dispute-test-${Date.now()}`
  const reference = `adm-pay-dp${String(Date.now()).slice(-10)}`
  let orgId = 0
  let payment: Awaited<ReturnType<typeof prisma.payment.create>>

  const balance = () =>
    prisma.walletTransaction.aggregate({ where: { org_id: orgId }, _sum: { amount_kes: true } }).then((r) => Number(r._sum.amount_kes ?? 0))

  beforeAll(async () => {
    orgId = (await prisma.advertiserOrg.create({ data: { name: tag } })).id
    const ledger = await prisma.walletTransaction.create({
      data: { org_id: orgId, kind: "top_up", amount_kes: 20000, provider: "paystack", reference, description: tag, occurred_at: new Date() },
    })
    payment = await prisma.payment.create({
      data: {
        org_id: orgId, reference, amount_kes: 20000, status: "success", channel: "card", paid_at: new Date(),
        created_by: "user_payer", wallet_transaction_id: ledger.id, provider_tx_id: BigInt(Date.now()),
      },
    })
  })
  beforeEach(() => {
    vi.clearAllMocks()
    refundList = []
  })
  /** Paystack now lists these refunds on the payment, and says so. */
  const listRefunds = async (on: { reference: string }, items: unknown[]) => {
    refundList = items
    await handleRefundEvent("refund.x", { transaction_reference: on.reference })
  }
  afterAll(async () => {
    await prisma.refund.deleteMany({ where: { org_id: orgId } })
    await prisma.auditEvent.deleteMany({ where: { org_id: orgId } })
    await prisma.payment.deleteMany({ where: { org_id: orgId } })
    await prisma.walletTransaction.deleteMany({ where: { org_id: orgId } })
    await prisma.advertiserOrg.deleteMany({ where: { id: orgId } })
    await prisma.$disconnect()
  })

  it("an opened chargeback takes the disputed amount off the balance once, and alerts ops once", async () => {
    dispute = { id: 501, status: "awaiting-merchant-feedback", refund_amount: 1500000, transaction: { reference, amount: 2000000 } }
    await handleDisputeEvent("charge.dispute.create", { id: 501 })
    await handleDisputeEvent("charge.dispute.remind", { id: 501 })
    expect(await balance()).toBe(5000)
    expect(alertOpsFinance).toHaveBeenCalledTimes(1)
    expect(alertOpsFinance.mock.calls[0]![0].title).toContain("Chargeback opened")
  })

  it("a refund that may pay out the open chargeback comes off at once, up to what is left, and goes back if it fails", async () => {
    const payout = { id: 9001, amount: 1500000, status: "pending", merchant_note: null, refunded_by: "" }
    await listRefunds(payment, [payout])
    expect(await balance()).toBe(0)
    await listRefunds(payment, [{ ...payout, status: "failed" }])
    expect(await balance()).toBe(5000)
  })

  it("a chargeback resolved in our favour puts the money back, once", async () => {
    dispute = { ...dispute, status: "resolved", resolution: "declined" }
    await handleDisputeEvent("charge.dispute.resolve", { id: 501 })
    await handleDisputeEvent("charge.dispute.resolve", { id: 501 })
    expect(await balance()).toBe(20000)
    expect(alertOpsFinance).toHaveBeenCalledTimes(1)
    expect(alertOpsFinance.mock.calls[0]![0].title).toContain("Chargeback won")
  })

  it("a chargeback lost to the payer stays debited", async () => {
    dispute = { id: 502, status: "resolved", resolution: "merchant-accepted", transaction: { reference, amount: 2000000 } }
    await handleDisputeEvent("charge.dispute.resolve", { id: 502 })
    expect(await balance()).toBe(0)
  })

  it("the nightly run catches a chargeback whose webhook never arrived, once", async () => {
    const other = `${reference}-9`
    await prisma.payment.create({ data: { org_id: orgId, reference: other, amount_kes: 20000, status: "success", created_by: "user_payer" } })
    disputeList = [{ id: 504, status: "awaiting-merchant-feedback", refund_amount: 300000, transaction: { reference: other } }]
    expect(await reconcileDisputes()).toEqual({ applied: 1 })
    expect(await reconcileDisputes()).toEqual({ applied: 0 }) // already debited
    expect(await balance()).toBe(-3000)
    expect(alertOpsFinance).toHaveBeenCalledTimes(1)
  })

  it("doesn't take back what was already refunded, and imports a refund made after a chargeback we won", async () => {
    const pay = async (n: number) => {
      const ref = `${reference}-${n}`
      const ledger = await prisma.walletTransaction.create({
        data: { org_id: orgId, kind: "top_up", amount_kes: 10000, provider: "paystack", reference: ref, description: tag, occurred_at: new Date() },
      })
      return prisma.payment.create({
        data: {
          org_id: orgId, reference: ref, amount_kes: 10000, status: "success", channel: "card", paid_at: new Date(),
          created_by: "user_payer", wallet_transaction_id: ledger.id, provider_tx_id: BigInt(Date.now()) * 10n + BigInt(n),
        },
      })
    }
    const refund = (id: number, amount: number) => ({ id, amount, status: "processed", merchant_note: null, refunded_by: "" }) as never
    const uniq = Date.now() % 1_000_000_000

    const accepted = await pay(1)
    let start = await balance()
    await listRefunds(accepted, [refund(uniq, 1000000)])
    dispute = { id: 601, status: "resolved", resolution: "merchant-accepted", refund_amount: 1000000, transaction: { reference: accepted.reference } }
    await handleDisputeEvent("charge.dispute.resolve", { id: 601 })
    expect(await balance()).toBe(start - 10000)

    const won = await pay(2)
    start = await balance()
    dispute = { id: 602, status: "resolved", resolution: "declined", refund_amount: 1000000, transaction: { reference: won.reference } }
    await handleDisputeEvent("charge.dispute.resolve", { id: 602 })
    expect(await balance()).toBe(start)
    await listRefunds(won, [refund(uniq + 1, 400000)])
    expect(await balance()).toBe(start - 4000)
  })

  it("follows a chargeback that is settled for less, or opened again after a win, and skips an uncredited payment", async () => {
    const pay = async (n: number, status = "success") => {
      const ref = `${reference}-${n}`
      await prisma.walletTransaction.create({
        data: { org_id: orgId, kind: "top_up", amount_kes: 10000, provider: "paystack", reference: ref, description: tag, occurred_at: new Date() },
      })
      await prisma.payment.create({ data: { org_id: orgId, reference: ref, amount_kes: 10000, status, created_by: "user_payer" } })
      return ref
    }
    const tell = async (id: number, ref: string, over: object) => {
      dispute = { id, refund_amount: 1000000, transaction: { reference: ref, amount: 1000000 }, ...over }
      await handleDisputeEvent("charge.dispute.x", { id })
      await handleDisputeEvent("charge.dispute.x", { id }) // Paystack repeats itself
    }

    const partial = await pay(11)
    let start = await balance()
    await tell(611, partial, { status: "awaiting-merchant-feedback" })
    expect(await balance()).toBe(start - 10000)
    await tell(611, partial, { status: "resolved", resolution: "merchant-accepted", refund_amount: 400000 })
    expect(await balance()).toBe(start - 4000)

    const again = await pay(12)
    start = await balance()
    await tell(612, again, { status: "awaiting-merchant-feedback" })
    await tell(612, again, { status: "resolved", resolution: "declined" })
    expect(await balance()).toBe(start)
    await tell(612, again, { status: "awaiting-merchant-feedback" })
    expect(await balance()).toBe(start - 10000)
    await tell(612, again, { status: "resolved", resolution: "declined" })
    expect(await balance()).toBe(start)

    const never = await pay(13, "amount_mismatch")
    start = await balance()
    await tell(613, never, { status: "awaiting-merchant-feedback" })
    expect(await balance()).toBe(start)
  })

  it("never takes more off the balance than the payment, however disputes and refunds overlap", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    const uniq = (Date.now() % 1_000_000_000) + 500
    const pay = async (n: number) => {
      const ref = `${reference}-${n}`
      await prisma.walletTransaction.create({
        data: { org_id: orgId, kind: "top_up", amount_kes: 1000, provider: "paystack", reference: ref, description: tag, occurred_at: new Date() },
      })
      const row = await prisma.payment.create({ data: { org_id: orgId, reference: ref, amount_kes: 1000, status: "success", created_by: "user_payer" } })
      const start = (await balance()) - 1000
      return { row, left: async () => (await balance()) - start }
    }
    const tell = async (id: number, ref: string, over: object) => {
      dispute = { id, transaction: { reference: ref, amount: 100000 }, ...over }
      await handleDisputeEvent("charge.dispute.x", { id })
      await handleDisputeEvent("charge.dispute.x", { id })
    }
    const refund = (id: number, kes: number, status = "processed") => ({ id: uniq + id, amount: kes * 100, status, merchant_note: null, refunded_by: "" }) as never
    const open = { status: "awaiting-merchant-feedback" }
    const won = { status: "resolved", resolution: "declined" }
    const lost = (kes: number) => ({ status: "resolved", resolution: "merchant-accepted", refund_amount: kes * 100 })

    const twice = await pay(21)
    await tell(701, twice.row.reference, open)
    await tell(702, twice.row.reference, open)
    expect(await twice.left()).toBe(0)

    const reopened = await pay(22)
    await tell(703, reopened.row.reference, open)
    await tell(703, reopened.row.reference, won)
    await listRefunds(reopened.row, [refund(1, 1000)])
    await tell(703, reopened.row.reference, open)
    expect(await reopened.left()).toBe(0)

    const failed = await pay(23)
    await listRefunds(failed.row, [refund(2, 400, "pending")])
    await tell(704, failed.row.reference, open)
    await listRefunds(failed.row, [refund(2, 400, "failed")])
    await tell(704, failed.row.reference, lost(1000))
    expect(await failed.left()).toBe(0)

    const separate = await pay(24)
    await tell(705, separate.row.reference, lost(300))
    await listRefunds(separate.row, [refund(3, 700)])
    expect(await separate.left()).toBe(0)

    const part = await pay(27)
    await tell(708, part.row.reference, { ...open, refund_amount: 30000 })
    await tell(708, part.row.reference, { ...open, refund_amount: null })
    expect(await part.left()).toBe(700)
    await tell(708, part.row.reference, { status: "resolved", resolution: "merchant-accepted", refund_amount: null })
    expect(await part.left()).toBe(700)

    const different = await pay(25)
    await listRefunds(different.row, [refund(4, 300)])
    await tell(706, different.row.reference, lost(400))
    expect(await different.left()).toBe(300)

    const partly = await pay(26)
    await tell(707, partly.row.reference, { ...open, refund_amount: 30000 })
    await listRefunds(partly.row, [refund(5, 1000, "pending")])
    await tell(707, partly.row.reference, won)
    await listRefunds(partly.row, [refund(5, 1000, "pending")])
    expect(await partly.left()).toBe(0)
    await listRefunds(partly.row, [refund(5, 1000, "failed")])
    expect(await partly.left()).toBe(1000)
  })

  it("ignores a dispute on a payment we don't have", async () => {
    dispute = { id: 503, status: "pending", transaction: { reference: "not-ours" } }
    await handleDisputeEvent("charge.dispute.create", { id: 503 })
    expect(alertOpsFinance).not.toHaveBeenCalled()
  })
})
