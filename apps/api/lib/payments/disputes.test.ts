import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"

let dispute: Record<string, unknown> = {}
let disputeList: Record<string, unknown>[] = []
vi.mock("@/lib/payments/paystack", async () => ({
  ...(await vi.importActual<typeof import("@/lib/payments/paystack")>("@/lib/payments/paystack")),
  paystackGet: vi.fn(async () => dispute),
  paystackPage: vi.fn(async () => ({ data: disputeList, meta: {} })),
}))
const alertOpsFinance = vi.fn()
vi.mock("@/lib/payments/money-notify", () => ({
  alertOpsFinance: (...a: unknown[]) => alertOpsFinance(...a),
  notifyRefundUpdate: vi.fn(),
}))

import { handleDisputeEvent, reconcileDisputes } from "./disputes"
import { applyPaystackRefunds } from "./refunds"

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
  beforeEach(() => vi.clearAllMocks())
  afterAll(async () => {
    await prisma.refund.deleteMany({ where: { org_id: orgId } })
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

  it("a refund Paystack makes to pay out the chargeback is not debited a second time", async () => {
    await applyPaystackRefunds(payment, [
      { id: 9001, amount: 1500000, status: "processed", merchant_note: null, refunded_by: "" } as never,
    ])
    expect(await balance()).toBe(5000)
    expect(await prisma.refund.count({ where: { org_id: orgId } })).toBe(0)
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
    disputeList = [{ id: 504, status: "awaiting-merchant-feedback", refund_amount: 300000, transaction: { reference } }]
    expect(await reconcileDisputes()).toEqual({ applied: 1 })
    expect(await reconcileDisputes()).toEqual({ applied: 0 }) // already debited
    expect(await balance()).toBe(-3000)
    expect(alertOpsFinance).toHaveBeenCalledTimes(1)
  })

  it("ignores a dispute on a payment we don't have", async () => {
    dispute = { id: 503, status: "pending", transaction: { reference: "not-ours" } }
    await handleDisputeEvent("charge.dispute.create", { id: 503 })
    expect(alertOpsFinance).not.toHaveBeenCalled()
  })
})
