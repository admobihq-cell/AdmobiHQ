import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"

/** Paystack as it stands now. Webhooks are only triggers, so every handler reads this. */
type FakeDispute = { id: number; status: string; resolution: string | null; refund_amount: number | null; createdAt?: string; transaction: { id: number; reference: string; amount: number } }
type FakeRefund = { id: number; transaction: number; amount: number; currency: string; status: string; merchant_note: string | null; refunded_by: string | null; dispute?: number | null; created_at?: string }
let txId = 0
let disputes: FakeDispute[] = []
let refunds: FakeRefund[] = []
let orgIsFree: () => Promise<unknown> = async () => undefined
const createRefund = vi.fn()

/** Nothing may hold the organization's lock while we talk to Paystack: this throws if something does. */
const outsideLock = () => orgIsFree()

vi.mock("@/lib/payments/paystack", async () => ({
  ...(await vi.importActual<typeof import("@/lib/payments/paystack")>("@/lib/payments/paystack")),
  verifyTransaction: vi.fn(async () => ({ id: txId })),
  createRefund: (...a: unknown[]) => createRefund(...a),
  listRefunds: vi.fn(async () => {
    await outsideLock()
    return structuredClone(refunds)
  }),
  paystackGet: vi.fn(async (path: string) => {
    await outsideLock()
    const found = disputes.find((d) => path === `/dispute/${d.id}`)
    if (!found) throw new Error(`no fake for ${path}`)
    return structuredClone(found)
  }),
  paystackPage: vi.fn(async (path: string) => {
    await outsideLock()
    if (!path.startsWith("/dispute?")) throw new Error(`no fake for ${path}`)
    return { data: structuredClone(disputes), meta: {} }
  }),
}))
const alertOpsFinance = vi.fn(async (_: { title: string; body: string }) => undefined)
vi.mock("@/lib/payments/money-notify", () => ({
  alertOpsFinance: (a: { title: string; body: string }) => alertOpsFinance(a),
  notifyRefundUpdate: vi.fn(async () => undefined),
}))

import { handleDisputeEvent, reconcileDisputes } from "./disputes"
import { PaystackError } from "./paystack"
import { handleRefundEvent, reconcileRefunds, refundCredit } from "./refunds"

const databaseUrl = testDatabaseUrl()

describe.skipIf(!databaseUrl).each(["wallet", "invoice"] as const)("one payment's disputes and refunds: %s", { timeout: 60_000 }, (kind) => {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
  const tag = `money-sync-${kind}-${Date.now()}`
  let seq = (Date.now() % 100_000_000) * 10 + (kind === "wallet" ? 0 : 500_000_000)
  let orgId = 0
  let documentId = 0
  let reference = ""
  /** Paystack dates what it makes: each thing a minute after the one before. */
  let minute = 0
  let dated = true

  const at = () => (dated ? new Date(Date.now() - 20 * 86_400_000 + ++minute * 60_000).toISOString() : undefined)

  async function start(kes = 1000) {
    await clean()
    disputes = []
    refunds = []
    minute = 0
    txId = ++seq
    reference = `adm-pay-ms${seq}`
    orgId = (await prisma.advertiserOrg.create({ data: { name: tag } })).id
    if (kind === "invoice") {
      const doc = await prisma.billingDocument.create({
        data: {
          kind: "invoice", number: `T-${seq}`, status: "sent", org_id: orgId, reference: tag, issue_date: new Date("2026-11-21"), due_date: new Date("2099-12-31"),
          customer: {}, seller: {}, created_by: tag, total_kes: kes, subtotal_kes: kes, discount_kes: 0, tax_kes: 0,
          lines: [{ description: "x", unit: "", quantity: 1, unitPriceKes: kes, taxable: false }],
        },
      })
      documentId = doc.id
      await prisma.billingDocumentPayment.create({ data: { document_id: doc.id, amount_kes: kes, method: "mpesa", paid_on: new Date(), created_by: tag, provider_ref: reference } })
    } else {
      await prisma.walletTransaction.create({ data: { org_id: orgId, kind: "top_up", amount_kes: kes, provider: "paystack", reference, description: tag, occurred_at: new Date() } })
    }
    await prisma.payment.create({
      data: {
        org_id: orgId, reference, amount_kes: kes, status: "success", channel: "card", paid_at: new Date(), created_by: "payer",
        provider_tx_id: BigInt(txId), billing_document_id: kind === "invoice" ? documentId : null,
      },
    })
  }
  async function clean() {
    const orgs = (await prisma.advertiserOrg.findMany({ where: { name: tag }, select: { id: true } })).map((o) => o.id)
    const where = { org_id: { in: orgs } }
    await prisma.billingDocumentPayment.deleteMany({ where: { document: { reference: tag } } })
    await prisma.refund.deleteMany({ where })
    await prisma.auditEvent.deleteMany({ where })
    await prisma.payment.deleteMany({ where })
    await prisma.walletTransaction.deleteMany({ where })
    await prisma.billingDocument.deleteMany({ where: { reference: tag } })
    await prisma.advertiserOrg.deleteMany({ where: { id: { in: orgs } } })
  }

  /** What is left of the payment, on the invoice or in the balance. */
  const left = async () =>
    kind === "invoice"
      ? Number((await prisma.billingDocumentPayment.aggregate({ where: { document_id: documentId }, _sum: { amount_kes: true } }))._sum.amount_kes ?? 0)
      : Number((await prisma.walletTransaction.aggregate({ where: { org_id: orgId }, _sum: { amount_kes: true } }))._sum.amount_kes ?? 0)
  const alerts = (match: string) => alertOpsFinance.mock.calls.map((c) => `${c[0].title} ${c[0].body}`).filter((text) => text.includes(match))

  /* What happens at Paystack. Nothing reaches us until a webhook or the nightly run. */
  const dispute = (kes: number | null) => {
    const d: FakeDispute = {
      id: ++seq, status: "awaiting-merchant-feedback", resolution: null, refund_amount: kes === null ? null : kes * 100, createdAt: at(),
      transaction: { id: txId, reference, amount: 100_000 },
    }
    disputes.unshift(d)
    return d
  }
  const win = (d: FakeDispute) => void Object.assign(d, { status: "resolved", resolution: "declined" })
  const lose = (d: FakeDispute, kes: number | null) => void Object.assign(d, { status: "resolved", resolution: "merchant-accepted", refund_amount: kes === null ? null : kes * 100 })
  const reopen = (d: FakeDispute) => void Object.assign(d, { status: "awaiting-merchant-feedback", resolution: null })
  const refund = (kes: number, over: Partial<FakeRefund> = {}) => {
    const r: FakeRefund = { id: ++seq, transaction: txId, amount: kes * 100, currency: "KES", status: "processed", merchant_note: null, refunded_by: "owner@x", created_at: at(), ...over }
    refunds.unshift(r)
    return r
  }
  /* Webhooks, each delivered twice. */
  const hearDispute = async (d: FakeDispute) => {
    for (let i = 0; i < 2; i++) await handleDisputeEvent("charge.dispute.x", { id: d.id })
  }
  const hearRefund = async () => {
    for (let i = 0; i < 2; i++) await handleRefundEvent("refund.x", { transaction_reference: reference })
  }
  const nightly = async () => {
    await reconcileRefunds()
    await reconcileDisputes()
  }

  beforeAll(() => {
    orgIsFree = () => prisma.$queryRaw`SELECT id FROM advertiser_orgs WHERE id = ${orgId} FOR UPDATE NOWAIT`
  })
  beforeEach(async () => {
    vi.clearAllMocks()
    vi.spyOn(console, "warn").mockImplementation(() => {})
    dated = true
    await start()
  })
  afterAll(async () => {
    await clean()
    await prisma.$disconnect()
  })

  it.each([[true, "webhooks"], [false, "webhooks"], [true, "nightly"], [false, "nightly"]])("A: a payout heard before its dispute's result comes off once (dated: %s, %s)", async (withDates, by) => {
    dated = withDates
    const d = dispute(600)
    await hearDispute(d)
    expect(await left()).toBe(400)
    lose(d, 300)
    refund(300)
    if (by === "nightly") await nightly()
    else await hearRefund()
    expect(await left()).toBe(700)
    await hearDispute(d)
    await nightly()
    expect(await left()).toBe(700)
    expect(alerts("Check this refund")).toHaveLength(0) // H: its own payout is the normal case
  })

  it("A: while the dispute still shows as open, its payout is left alone and ops is told once", async () => {
    const d = dispute(600)
    await hearDispute(d)
    refund(300)
    await hearRefund()
    await nightly()
    expect(await left()).toBe(400)
    expect(await prisma.refund.count({ where: { org_id: orgId } })).toBe(0)
    expect(alerts("Check this refund")).toHaveLength(1)
    lose(d, 300)
    await hearDispute(d)
    expect(await left()).toBe(700)
    expect(alerts("Check this refund")).toHaveLength(1)
  })

  it("B1: a refund left out during a dispute comes off as soon as the dispute is won", async () => {
    const d = dispute(600)
    await hearDispute(d)
    refund(300)
    await hearRefund()
    win(d)
    await hearDispute(d)
    expect(await left()).toBe(700)
  })

  it("B2: a second open dispute takes the money as soon as the first is won", async () => {
    const [a, b] = [dispute(null), dispute(null)]
    await hearDispute(a)
    await hearDispute(b)
    win(a)
    await hearDispute(a)
    expect(await left()).toBe(0)
  })

  it.each([[100_000], [null]])("C: a dispute grows when an earlier refund fails, and keeps it if the result names no amount (opened naming %s)", async (named) => {
    const r = refund(400, { status: "pending" })
    await hearRefund()
    const d = dispute(named === null ? null : named / 100)
    await hearDispute(d)
    r.status = "failed"
    await hearRefund()
    expect(await left()).toBe(0)
    lose(d, null)
    await hearDispute(d)
    expect(await left()).toBe(0)
  })

  it("C: a dispute lost with no amount named, holding less than what is left, asks ops to check once", async () => {
    const d = dispute(300)
    await hearDispute(d)
    lose(d, null)
    await hearDispute(d)
    await nightly()
    expect(await left()).toBe(700)
    expect(alerts("names no amount")).toHaveLength(1)
  })

  it("D: refunds made before a dispute of the same amount come off as well", async () => {
    refund(500)
    refund(300)
    const d = dispute(500)
    await hearDispute(d)
    await hearRefund()
    expect(await left()).toBe(0)
  })

  it("D: with nothing to tell them apart, they come off once the dispute is over", async () => {
    dated = false
    const d = dispute(500)
    await hearDispute(d)
    refund(500)
    refund(300)
    await hearRefund()
    expect(await left()).toBe(500)
    lose(d, 500)
    refund(500)
    await hearDispute(d)
    expect(await left()).toBe(0)
  })

  it("a refund that names its dispute is that dispute's payout, whatever the amount and even if it came first", async () => {
    const d = dispute(600)
    refund(250, { dispute: d.id })
    await hearRefund()
    await hearDispute(d)
    expect(await left()).toBe(400)
    lose(d, null)
    await hearDispute(d)
    expect(await left()).toBe(750)
    expect(alerts("Check this refund")).toHaveLength(0)
  })

  it("an archived dispute changes nothing we already recorded", async () => {
    const d = dispute(600)
    await hearDispute(d)
    win(d)
    await hearDispute(d)
    Object.assign(d, { status: "archived", resolution: null })
    await hearDispute(d)
    expect(await left()).toBe(1000)
  })

  if (kind === "wallet") {
    it("a refund Paystack rejects gives its money to the open dispute at once", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {})
      const d = dispute(null)
      // The dispute opens while our refund is on its way, so it can take only 600 of the 1000.
      createRefund.mockImplementation(async () => {
        await handleDisputeEvent("charge.dispute.create", { id: d.id })
        expect(await left()).toBe(0)
        throw new PaystackError("no", 400, null)
      })
      await refundCredit({ orgId, amountKes: 400, reason: "x", opsEmail: "o@x" })
      expect(await left()).toBe(0)
    })
  }

  /**
   * Random lives of one 1000 KES payment against a simple model: what is off is the live refunds, plus what each open
   * or lost dispute claims, and never more than the payment. Events get lost, repeated and mixed up; one nightly run
   * puts the rest right. Rerun one failure with MONEY_SEED=<seed>; MONEY_RUNS=<n> runs more.
   */
  it("random disputes and refunds always end on the right total", { timeout: 600_000 }, async () => {
    const first = Number(process.env.MONEY_SEED ?? 1)
    const runs = process.env.MONEY_SEED ? 1 : Number(process.env.MONEY_RUNS ?? 20)
    for (let seed = first; seed < first + runs; seed++) {
      let state = seed * 2_654_435_761
      const rand = (n: number) => {
        state = (Math.imul(state ^ (state >>> 15), 2_246_822_507) + 0x6d2b79f5) | 0
        return ((state ^ (state >>> 13)) >>> 0) % n
      }
      await start()
      const links = rand(3) === 0
      dated = rand(3) > 0
      const log: string[] = [`links ${links}, dates ${dated}`]
      const claims = new Map<FakeDispute, number>()
      const payouts = new Set<FakeRefund>()
      const live = () => refunds.filter((r) => r.status !== "failed" && !payouts.has(r))
      const isOpen = (d: FakeDispute) => d.status !== "resolved"
      const queue: (() => Promise<void>)[] = []
      const tell = (send: () => Promise<void>) => {
        for (let copies = rand(4); copies > 0; copies--) queue.splice(rand(queue.length + 1), 0, send)
      }
      const aboutDispute = (d: FakeDispute) => tell(() => handleDisputeEvent("charge.dispute.x", { id: d.id }))
      const aboutRefund = () => tell(() => handleRefundEvent("refund.x", { transaction_reference: reference }))
      const deliver = async (n: number) => {
        for (; n > 0 && queue.length; n--) await queue.shift()!()
        const now = await left()
        expect(now >= 0 && now <= 1000, `left ${now}, seed ${seed}\n${log.join("\n")}`).toBe(true)
      }
      const settle = async (d: FakeDispute) => {
        if (rand(2)) {
          win(d)
          claims.delete(d)
          log.push(`won ${d.id}`)
        } else {
          const claimed = claims.get(d)!
          const kes = rand(2) ? claimed : 100 * (1 + rand(claimed / 100))
          // The payout can show up while the dispute still reads as open.
          const payout = refund(kes, { status: rand(2) ? "processed" : "pending", ...(links ? { dispute: d.id } : {}) })
          payouts.add(payout)
          log.push(`lost ${d.id} for ${kes}, payout ${payout.id}`)
          if (rand(2)) {
            aboutRefund()
            await deliver(2)
          }
          lose(d, kes === 1000 && rand(3) === 0 ? null : kes)
          claims.set(d, kes)
          aboutRefund()
        }
        aboutDispute(d)
      }

      for (let step = 0; step < 8; step++) {
        const open = disputes.filter(isOpen)
        const roll = rand(6)
        if (roll <= 1 && disputes.length < 3) {
          const kes = rand(2) ? 1000 : 100 * (1 + rand(9))
          const d = dispute(kes === 1000 && rand(2) ? null : kes)
          claims.set(d, kes)
          log.push(`dispute ${d.id} for ${d.refund_amount === null ? "all" : kes}`)
          aboutDispute(d)
        } else if (roll === 2) {
          // Paystack refuses to refund more than is left.
          const room = 1000 - refunds.filter((r) => r.status !== "failed").reduce((sum, r) => sum + r.amount / 100, 0)
          if (room >= 100) {
            const r = refund(100 * (1 + rand(room / 100)), { status: "pending" })
            log.push(`refund ${r.id} of ${r.amount / 100}`)
            aboutRefund()
          }
        } else if (roll === 3) {
          const r = live().find((x) => x.status === "pending")
          if (r) {
            r.status = rand(2) ? "failed" : "processed"
            log.push(`refund ${r.id} ${r.status}`)
            aboutRefund()
          }
        } else if (roll === 4 && open.length) await settle(open[rand(open.length)]!)
        else {
          const d = disputes.find((x) => x.resolution === "declined")
          if (d) {
            reopen(d)
            claims.set(d, d.refund_amount === null ? 1000 : d.refund_amount / 100)
            log.push(`reopened ${d.id}`)
            aboutDispute(d)
          }
        }
        await deliver(rand(4))
      }
      // A refund made during an open dispute may be its payout, so it waits for the result.
      if (live().length) for (const d of disputes.filter(isOpen)) await settle(d)
      await deliver(queue.length)
      await nightly()
      const off = live().reduce((sum, r) => sum + r.amount / 100, 0) + [...claims.values()].reduce((sum, kes) => sum + kes, 0)
      expect(await left(), `seed ${seed}\n${log.join("\n")}`).toBe(Math.max(0, 1000 - off))
      await nightly()
      expect(await left(), `second night, seed ${seed}`).toBe(Math.max(0, 1000 - off))
    }
  })
})
