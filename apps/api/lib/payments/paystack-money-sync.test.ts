import { AsyncLocalStorage } from "node:async_hooks"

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
let onRead = () => {}
let orgIsFree: () => Promise<unknown> = async () => undefined
const createRefund = vi.fn()

/** Nothing may hold the organization's lock while we talk to Paystack: this throws if something does. Another run at once may, so not then. */
const outsideLock = async () => {
  if (!slowRun.getStore()) await orgIsFree()
}
/** A run whose n-th read from Paystack was answered long ago and only arrives once `until` is done. */
const slowRun = new AsyncLocalStorage<{ read: number; until: Promise<void> }>()
const arrive = async <T>(answer: T): Promise<T> => {
  const run = slowRun.getStore()
  const now = structuredClone(answer)
  if (run && run.read-- === 0) await run.until
  return now
}

vi.mock("@/lib/payments/paystack", async () => ({
  ...(await vi.importActual<typeof import("@/lib/payments/paystack")>("@/lib/payments/paystack")),
  verifyTransaction: vi.fn(async () => ({ id: txId })),
  createRefund: (...a: unknown[]) => createRefund(...a),
  listRefunds: vi.fn(async () => {
    await outsideLock()
    onRead()
    return arrive(refunds)
  }),
  paystackGet: vi.fn(async (path: string) => {
    await outsideLock()
    const found = disputes.find((d) => path === `/dispute/${d.id}`)
    if (!found) throw new Error(`no fake for ${path}`)
    return arrive(found)
  }),
  paystackPage: vi.fn(async (path: string) => {
    await outsideLock()
    if (!path.startsWith("/dispute?")) throw new Error(`no fake for ${path}`)
    return { data: await arrive(disputes), meta: {} }
  }),
}))
let onAlert: (title: string) => Promise<void> = async () => {}
const alertOpsFinance = vi.fn(async (a: { title: string; body: string }) => onAlert(a.title))
const notifyRefundUpdate = vi.fn(async (_notice: { stage: string }) => undefined)
vi.mock("@/lib/payments/money-notify", () => ({
  alertOpsFinance: (a: { title: string; body: string }) => alertOpsFinance(a),
  notifyRefundUpdate: (a: { stage: string }) => notifyRefundUpdate(a),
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
  /** Paystack archives old disputes, and then no longer says how they ended. */
  const archive = (d: FakeDispute) => void Object.assign(d, { status: "archived", resolution: null })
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
  const notices = () => notifyRefundUpdate.mock.calls.map((c) => c[0].stage)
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
    onRead = () => {}
    onAlert = async () => {}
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

  it.each([[true], [false]])("N3: a refund that may be an open dispute's payout comes off at once, and goes back once it proves to be (dated: %s)", async (withDates) => {
    dated = withDates
    const d = dispute(600)
    await hearDispute(d)
    refund(300)
    await hearRefund()
    await nightly()
    expect(await left()).toBe(100)
    expect(alerts("Check this refund")).toHaveLength(1)
    expect(alerts("Refund recorded")).toHaveLength(0)
    lose(d, 300)
    await hearDispute(d)
    expect(await left()).toBe(700)
    await nightly()
    archive(d)
    await nightly()
    expect(await left()).toBe(700)
    expect(alerts("Check this refund")).toHaveLength(1)
    expect(notices()).toEqual([]) // the customer never asked for that one
  })

  it("B1: a refund made during a dispute is the customer's own once the dispute is won", async () => {
    const d = dispute(600)
    await hearDispute(d)
    refund(300)
    await hearRefund()
    expect(notices()).toEqual([])
    win(d)
    await hearDispute(d)
    await nightly()
    expect(await left()).toBe(700)
    expect(notices()).toEqual(["processed"]) // it was a refund of its own, so now they hear of it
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

  it("D: with nothing to tell them apart, all of them are off, before and after the result", async () => {
    dated = false
    const d = dispute(500)
    await hearDispute(d)
    refund(500)
    refund(300)
    await hearRefund()
    expect(await left()).toBe(0)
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

  it.each([[true], [false]])("N1: a lost dispute keeps its payout when Paystack archives it without a result (dated: %s)", async (withDates) => {
    dated = withDates
    const d = dispute(600)
    await hearDispute(d)
    lose(d, 300)
    await hearDispute(d)
    refund(300)
    archive(d)
    await nightly()
    await nightly()
    expect(await left()).toBe(700)
    expect(alerts("archived")).toHaveLength(1)
  })

  it("N1: with the result missed as well, nothing is left free by mistake, and ops is told", async () => {
    const d = dispute(600)
    await hearDispute(d)
    refund(300)
    archive(d)
    await nightly()
    await nightly()
    expect(await left()).toBe(100)
    expect(alerts("archived")).toHaveLength(1)
    expect(alerts("Check this refund")).toHaveLength(1)
  })

  it("N1: a payout of an archived dispute we never heard of comes off", async () => {
    const d = dispute(600)
    archive(d)
    refund(300, { dispute: d.id })
    await nightly()
    await nightly()
    expect(await left()).toBe(700)
  })

  it("N2: a refund that fails while a run waits for the lock gets nothing added", async () => {
    const d = dispute(600)
    await hearDispute(d)
    const r = refund(700, { status: "pending" })
    await hearRefund()
    expect(await left()).toBe(0)
    win(d)
    let other: Promise<unknown> = Promise.resolve()
    // Right after the run gave the dispute's money back, another one takes the lock and fails the refund.
    onAlert = async (title) => {
      if (!title.startsWith("Chargeback won")) return
      onAlert = async () => {}
      r.status = "failed"
      let locked = () => {}
      const hasLock = new Promise<void>((resolve) => (locked = resolve))
      other = prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM advertiser_orgs WHERE id = ${orgId} FOR UPDATE`
        locked()
        await new Promise((resolve) => setTimeout(resolve, 400))
        const row = await tx.refund.update({ where: { reference: `ps-refund-${r.id}` }, data: { status: "failed" } })
        const back = { amount_kes: row.amount_kes }
        if (kind === "invoice") await tx.billingDocumentPayment.create({ data: { ...back, document_id: documentId, method: "other", paid_on: new Date(), created_by: tag, provider_ref: `${row.reference}-reversal` } })
        else await tx.walletTransaction.create({ data: { ...back, org_id: orgId, kind: "adjustment", provider: "paystack", reference: `${row.reference}-reversal`, description: tag, occurred_at: new Date() } })
      })
      await hasLock
    }
    await handleDisputeEvent("charge.dispute.resolve", { id: d.id })
    await other
    await nightly()
    expect(await left()).toBe(1000)
  })

  it("N3: a possible payout never takes more than is left, also when the dispute itself could take nothing", async () => {
    refund(1000)
    await hearRefund()
    const d = dispute(1000)
    await hearDispute(d)
    refund(800)
    await hearRefund()
    expect(await left()).toBe(0)
    lose(d, 800)
    await hearDispute(d)
    expect(await left()).toBe(0)
  })

  it("N3: a refund larger than the dispute, cut short by it, is never its payout", async () => {
    dated = false
    const other = refund(500, { status: "pending" })
    await hearRefund()
    const d = dispute(300)
    await hearDispute(d)
    refund(500)
    await hearRefund()
    expect(await left()).toBe(0)
    lose(d, null)
    await hearDispute(d)
    other.status = "failed"
    await hearRefund()
    expect(await left()).toBe(200)
  })

  it("N3: lost without an amount, a smaller refund comes off at once too, with both alerts", async () => {
    const d = dispute(600)
    await hearDispute(d)
    lose(d, null)
    refund(300)
    await hearRefund()
    await nightly()
    expect(await left()).toBe(100)
    expect(alerts("Check this refund")).toHaveLength(1)
    expect(alerts("names no amount")).toHaveLength(1)
  })

  it.each([[0], [1]])("N4: an answer from before the result, arriving after it, doesn't stay (read %s is the old one)", async (read) => {
    const d = dispute(600)
    await hearDispute(d)
    let release = () => {}
    const until = new Promise<void>((resolve) => (release = resolve))
    // The dispute's own webhook could be the slow one as well, so this goes in by the refund door.
    const slow = slowRun.run({ read, until }, () => handleRefundEvent("refund.x", { transaction_reference: reference }))
    await new Promise((resolve) => setTimeout(resolve, 200))
    lose(d, 300)
    refund(300)
    await hearDispute(d)
    expect(await left()).toBe(700)
    release()
    await slow
    expect(await left()).toBe(700)
  })

  it("N4: a payment that never settles is given up on, and ops is told once", async () => {
    const d = dispute(600)
    const error = vi.spyOn(console, "error").mockImplementation(() => {})
    let reads = 0
    onRead = () => (reads++ % 2 ? win(d) : reopen(d))
    await handleRefundEvent("refund.x", { transaction_reference: reference })
    await handleRefundEvent("refund.x", { transaction_reference: reference })
    expect(reads).toBeLessThan(30)
    expect(error).toHaveBeenCalled()
    expect(alerts("keeps changing")).toHaveLength(1)
    error.mockRestore()
  })

  it.each([[300], [null]])("N5: two refunds that name one dispute are added up (result names %s)", async (kes) => {
    const d = dispute(600)
    await hearDispute(d)
    lose(d, kes)
    refund(150, { dispute: d.id })
    refund(150, { dispute: d.id })
    await hearRefund()
    await nightly()
    expect(await left()).toBe(700)
    expect(alerts("Check this")).toHaveLength(0)
  })

  it("a failed refund of the same amount leaves it open which one paid the dispute: both stay off, and ops is told", async () => {
    dated = false
    const d = dispute(300)
    await hearDispute(d)
    const payout = refund(300, { status: "pending" })
    refund(300)
    lose(d, 300)
    await hearRefund()
    expect(await left()).toBe(400)
    payout.status = "failed"
    await hearRefund()
    await nightly()
    expect(await left()).toBe(400)
    expect(alerts("Check this refund").length).toBeGreaterThan(0)
  })

  if (kind === "wallet") {
    it("N3: our own refund tool can't send more than the payment has left", async () => {
      dispute(300)
      await hearDispute(disputes[0]!)
      refund(300)
      await hearRefund()
      expect(await left()).toBe(400)
      // Other money in the balance doesn't make this payment refundable for more.
      await prisma.walletTransaction.create({ data: { org_id: orgId, kind: "top_up", amount_kes: 5000, provider: "manual", description: tag, occurred_at: new Date() } })
      createRefund.mockImplementation(async () => ({ id: ++seq, status: "pending" }))
      await expect(refundCredit({ orgId, amountKes: 401, reason: "x", opsEmail: "o@x" })).rejects.toThrow(RangeError)
      await refundCredit({ orgId, amountKes: 400, reason: "x", opsEmail: "o@x" })
      expect(createRefund).toHaveBeenCalledTimes(1)
    })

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
   * Random lives of one 1000 KES payment. `off` is worked out from how things stand at Paystack at the end, without our
   * code: live refunds of their own, what open and lost disputes claim, and for a dispute archived without a result the
   * payouts that really went out. Events get lost, repeated and mixed up, and runs overlap with answers of different
   * ages; one nightly run puts the rest right. Where Paystack's final state can't tell (`unclear`), we may hold more
   * than that, never less, and ops must have been told.
   * Rerun one failure with MONEY_SEED=<seed>; MONEY_RUNS=<n> runs more, from MONEY_FROM=<seed>.
   */
  it("random disputes and refunds always end on the right total", { timeout: 3_600_000 }, async () => {
    const first = Number(process.env.MONEY_SEED ?? process.env.MONEY_FROM ?? 1)
    const runs = process.env.MONEY_SEED ? 1 : Number(process.env.MONEY_RUNS ?? 50)
    let unclearLives = 0
    for (let seed = first; seed < first + runs; seed++) {
      let state = seed * 2_654_435_761
      const rand = (n: number) => {
        state = (Math.imul(state ^ (state >>> 15), 2_246_822_507) + 0x6d2b79f5) | 0
        return ((state ^ (state >>> 13)) >>> 0) % n
      }
      await start()
      alertOpsFinance.mockClear()
      dated = rand(3) > 0
      const linked = rand(3) // never, sometimes, always
      const log: string[] = [`dates ${dated}, links ${linked}`]
      const where = () => `seed ${seed}\n${log.join("\n")}`
      const claims = new Map<FakeDispute, number>()
      const payouts = new Map<FakeRefund, FakeDispute>()
      const live = (r: FakeRefund) => r.status !== "failed"
      const isOpen = (d: FakeDispute) => d.status === "awaiting-merchant-feedback"
      const isArchived = (d: FakeDispute) => d.status === "archived"
      const queue: (() => Promise<void>)[] = []
      const aboutDispute = (d: FakeDispute) => () => handleDisputeEvent("charge.dispute.x", { id: d.id })
      const aboutRefund = () => handleRefundEvent("refund.x", { transaction_reference: reference })
      const tell = (send: () => Promise<void>) => {
        for (let copies = rand(4); copies > 0; copies--) queue.splice(rand(queue.length + 1), 0, send)
      }
      let slow: { release: () => void; done: Promise<void> } | null = null
      const finishSlow = async () => {
        slow?.release()
        await slow?.done
        slow = null
      }
      const check = async () => {
        const now = await left()
        expect(now >= 0 && now <= 1000, `left ${now}, ${where()}`).toBe(true)
      }
      const deliver = async (n: number) => {
        for (; n > 0 && queue.length; n--) {
          const send = queue.shift()!
          const how = rand(6)
          if (how === 0 && !slow) {
            let release = () => {}
            const until = new Promise<void>((resolve) => (release = resolve))
            slow = { release, done: slowRun.run({ read: rand(3), until }, send) }
            await new Promise((resolve) => setTimeout(resolve, 15))
            log.push("a run got stuck on an answer")
          } else if (how === 1 && queue.length) {
            const both = [send, queue.shift()!]
            await Promise.all(both.map((run) => slowRun.run({ read: -1, until: Promise.resolve() }, run)))
          } else await slowRun.run({ read: -1, until: Promise.resolve() }, send)
        }
        if (slow && rand(3) === 0) {
          log.push("the stuck run went on")
          await finishSlow()
        }
        await check()
      }
      const settle = async (d: FakeDispute) => {
        if (rand(2)) {
          win(d)
          log.push(`won ${d.id}`)
        } else {
          const claimed = claims.get(d)!
          const kes = rand(2) ? claimed : 100 * (1 + rand(claimed / 100))
          const named = linked === 2 || (linked === 1 && rand(2) === 0)
          const parts = named && kes >= 200 && rand(3) === 0 ? [100, kes - 100] : [kes]
          // The payout can show up while the dispute still reads as open.
          for (const part of parts) {
            const payout = refund(part, { status: rand(2) ? "processed" : "pending", ...(named ? { dispute: d.id } : {}) })
            payouts.set(payout, d)
            log.push(`payout ${payout.id} of ${part} for ${d.id}${named ? ", named" : ""}`)
          }
          if (rand(2)) {
            tell(aboutRefund)
            await deliver(2)
          }
          lose(d, rand(4) === 0 ? null : kes)
          claims.set(d, kes)
          log.push(`lost ${d.id} for ${kes}${d.refund_amount === null ? ", no amount" : ""}`)
          tell(aboutRefund)
        }
        tell(aboutDispute(d))
      }

      for (let step = 0; step < 9; step++) {
        const open = disputes.filter(isOpen)
        const roll = rand(7)
        if (roll <= 1 && disputes.length < 3) {
          const kes = rand(2) ? 1000 : 100 * (1 + rand(9))
          const d = dispute(kes === 1000 && rand(2) ? null : kes)
          claims.set(d, kes)
          log.push(`dispute ${d.id} for ${d.refund_amount === null ? "all" : kes}`)
          tell(aboutDispute(d))
        } else if (roll === 2) {
          // Paystack refuses to refund more than is left.
          const room = 1000 - refunds.filter(live).reduce((sum, r) => sum + r.amount / 100, 0)
          if (room >= 100) {
            const r = refund(100 * (1 + rand(room / 100)), { status: "pending" })
            log.push(`refund ${r.id} of ${r.amount / 100}`)
            tell(aboutRefund)
          }
        } else if (roll === 3) {
          // A payout whose dispute names no amount doesn't fail here: nothing at Paystack would then say what is owed.
          const r = refunds.find((x) => x.status === "pending" && payouts.get(x)?.refund_amount !== null)
          if (r) {
            r.status = rand(2) ? "failed" : "processed"
            log.push(`refund ${r.id} ${r.status}`)
            tell(aboutRefund)
          }
        } else if (roll === 4 && open.length) await settle(open[rand(open.length)]!)
        else if (roll === 5) {
          const d = disputes.find((x) => x.status === "resolved")
          if (d && rand(2)) {
            archive(d)
            log.push(`archived ${d.id}`)
            tell(aboutDispute(d))
          }
        } else {
          const d = disputes.find((x) => x.resolution === "declined")
          if (d) {
            reopen(d)
            claims.set(d, d.refund_amount === null ? 1000 : d.refund_amount / 100)
            log.push(`reopened ${d.id}`)
            tell(aboutDispute(d))
          }
        }
        await deliver(rand(4))
      }
      await deliver(queue.length)
      await finishSlow()
      await nightly()

      const sum = (list: FakeRefund[]) => list.reduce((total, r) => total + r.amount / 100, 0)
      const paidFor = (d: FakeDispute) => refunds.filter((r) => live(r) && payouts.get(r) === d)
      const off =
        sum(refunds.filter((r) => live(r) && !payouts.has(r))) +
        disputes.reduce((total, d) => total + (d.resolution === "declined" ? 0 : isArchived(d) ? sum(paidFor(d)) : claims.get(d)!), 0)
      const unclear = disputes.some(
        (d) =>
          isArchived(d) ||
          (d.resolution === "merchant-accepted" &&
            (d.refund_amount === null ? paidFor(d).some((r) => !r.dispute) : refunds.some((r) => !live(r) && (r.dispute === d.id || (!r.dispute && r.amount === d.refund_amount))))),
      )
      const right = Math.max(0, 1000 - off)
      const ours = await left()
      if (ours !== right) {
        unclearLives++
        expect(unclear, `left ${ours} of ${right}, ${where()}`).toBe(true)
        expect(ours, where()).toBeLessThan(right)
        expect(alerts("Check this").length, `ops wasn't told, ${where()}`).toBeGreaterThan(0)
      }
      expect(alerts("keeps changing"), where()).toHaveLength(0)
      await nightly()
      expect(await left(), `second night, ${where()}`).toBe(ours)
    }
    if (runs > 50) console.log(`${kind}: ${runs} lives from seed ${first}, ${unclearLives} held more than Paystack's final state proves`)
  })
})
