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
const slowRun = new AsyncLocalStorage<{ read: number; until: Promise<void>; isLate?: boolean }>()
const arrive = async <T>(answer: T): Promise<T> => {
  const run = slowRun.getStore()
  const now = structuredClone(answer)
  if (run && run.read-- === 0) {
    await run.until
    run.isLate = true
  }
  return now
}
const hear = (answer: FakeDispute[]) => {
  // A late answer may rightly be thrown away, as another run can have acted on a newer one. And what a webhook's handler
  // reads first only says which payment it is about.
  const run = slowRun.getStore()
  if (!run || run.isLate === false) for (const d of answer) if (d.resolution) heardResult.add(d.id)
  return answer
}
/** What Paystack has told us: the disputes an answer gave a result for. */
const heardResult = new Set<number>()

vi.mock("@/lib/payments/paystack", async () => ({
  ...(await vi.importActual<typeof import("@/lib/payments/paystack")>("@/lib/payments/paystack")),
  verifyTransaction: vi.fn(async () => ({ id: txId })),
  createRefund: (...a: unknown[]) => createRefund(...a),
  listRefunds: vi.fn(async () => {
    await outsideLock()
    onRead()
    const run = slowRun.getStore()
    if (run) run.isLate = false
    return arrive(refunds)
  }),
  paystackGet: vi.fn(async (path: string) => {
    await outsideLock()
    const found = disputes.find((d) => path === `/dispute/${d.id}`)
    if (!found) throw new Error(`no fake for ${path}`)
    return hear(await arrive([found]))[0]
  }),
  paystackPage: vi.fn(async (path: string) => {
    await outsideLock()
    if (!path.startsWith("/dispute?")) throw new Error(`no fake for ${path}`)
    return { data: hear(await arrive(disputes)), meta: {} }
  }),
}))
let onAlert: (title: string) => Promise<void> = async () => {}
const alertOpsFinance = vi.fn(async (a: { title: string; body: string }) => onAlert(a.title))
let onNotice: (notice: { stage: string; amountKes: number }) => Promise<void> = async () => {}
const notifyRefundUpdate = vi.fn(async (notice: { stage: string; amountKes: number }) => onNotice(notice))
vi.mock("@/lib/payments/money-notify", () => ({
  alertOpsFinance: (a: { title: string; body: string }) => alertOpsFinance(a),
  notifyRefundUpdate: (a: { stage: string; amountKes: number }) => notifyRefundUpdate(a),
}))

import { handleDisputeEvent, reconcileDisputes } from "./disputes"
import { PaystackError } from "./paystack"
import { handleRefundEvent, reconcileRefunds, reconcileUnsentRefunds, refundCredit } from "./refunds"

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
  const reopen = (d: FakeDispute) => {
    Object.assign(d, { status: "awaiting-merchant-feedback", resolution: null })
    heardResult.delete(d.id)
  }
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
    onNotice = async () => {}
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

  it("an old answer doesn't tell the customer of a refund that has failed since", async () => {
    await hearDispute(dispute(600))
    const r = refund(300, { status: "pending" })
    await hearRefund()
    let release = () => {}
    const until = new Promise<void>((resolve) => (release = resolve))
    const slow = slowRun.run({ read: 0, until }, () => handleRefundEvent("refund.x", { transaction_reference: reference }))
    await new Promise((resolve) => setTimeout(resolve, 200))
    r.status = "failed"
    await slowRun.run({ read: -1, until: Promise.resolve() }, hearRefund)
    release()
    await slow
    expect([await left(), notices()]).toEqual([400, []])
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

  describe.each([[300], [600]])("P1: the payout of a dispute lost for %s fails", (kes) => {
    it.each(
      [true, false].flatMap((withDates) => [true, false].flatMap((linked) => (["archived first", "failed first"] as const).map((order) => [order, withDates, linked] as const))),
    )("%s: the dispute keeps the money (dated: %s, names its dispute: %s)", async (order, withDates, linked) => {
      dated = withDates
      const d = dispute(kes)
      const over = { status: "pending", ...(linked ? { dispute: d.id } : {}) }
      await hearDispute(d)
      const payout = refund(kes, over)
      await hearRefund()
      lose(d, kes)
      await hearDispute(d)
      expect(await left()).toBe(1000 - kes)
      const archives = async () => {
        archive(d)
        await hearDispute(d)
      }
      if (order === "archived first") await archives()
      // Named from the start, it was never taken off as a refund, so the dispute still holds it when it is archived.
      if (!linked) alertOpsFinance.mockClear()
      payout.status = "failed"
      await hearRefund()
      expect(await left()).toBe(1000 - kes)
      if (order === "failed first") await archives()
      await nightly()
      expect(await left()).toBe(1000 - kes)
      // Paystack tries again, twice.
      for (let i = 0; i < 2; i++) {
        const again = refund(kes, over)
        await hearRefund()
        await nightly()
        expect(await left()).toBe(1000 - kes)
        again.status = i ? "processed" : "failed"
        await hearRefund()
        expect(await left()).toBe(1000 - kes)
      }
      const failed = alerts("Check this chargeback: its payout failed")
      expect(failed).toHaveLength(1)
      expect(failed[0]).toContain(String(d.id))
      if (!linked) expect(alerts("")).toEqual(failed)
      expect(notices()).toEqual([])
    })
  })

  it("P1: the money is back under the dispute in the same step that fails the refund", async () => {
    const d = dispute(300)
    await hearDispute(d)
    const payout = refund(300, { status: "pending" })
    await hearRefund()
    lose(d, 300)
    await hearDispute(d)
    archive(d)
    payout.status = "failed"
    // Paystack goes silent right after we read it once: no second pass puts anything right.
    let reads = 0
    onRead = () => {
      if (reads++) throw new Error("paystack is down")
    }
    await expect(handleRefundEvent("refund.x", { transaction_reference: reference })).rejects.toThrow("down")
    expect(await left()).toBe(700)
  })

  it.each([[true], [false]])("P1: when the dispute named no amount, the alert says the next refund may come off too (names its dispute: %s)", async (linked) => {
    const d = dispute(300)
    await hearDispute(d)
    const over = linked ? { dispute: d.id } : {}
    const payout = refund(300, { status: "pending", ...over })
    lose(d, null)
    await hearDispute(d)
    await nightly()
    payout.status = "failed"
    await hearRefund()
    const failed = alerts("Check this chargeback: its payout failed")
    expect(failed).toHaveLength(1)
    expect(failed[0]).not.toContain("isn't taken off again")
    expect(failed[0]).toContain("named no amount")
    const before = await left()
    refund(300, over)
    await hearRefund()
    await nightly()
    // Taken as the new payout when it doesn't name the dispute, so nothing came off. It may have been for another reason.
    if (!linked) expect(failed[0]).toContain("If it was a refund for another reason and did not come off, take it off by hand.")
    expect([before, await left()]).toEqual([700, linked ? 400 : 700])
  })

  describe("P1: a lost dispute is paid out in parts that name it, and a part fails", () => {
    const failedAlerts = () => alerts("Check this chargeback: its payout failed")
    /** 600 KES lost, in two parts of 300. The ones asked for have failed. */
    const inParts = async ({ failFirst = false, both = false } = {}) => {
      const d = dispute(600)
      await hearDispute(d)
      const parts = [refund(300, { status: "pending", dispute: d.id }), refund(300, { dispute: d.id })]
      const fail = async () => {
        for (const part of both ? parts : parts.slice(0, 1)) part.status = "failed"
        await hearRefund()
      }
      if (failFirst) await fail()
      lose(d, 600)
      await hearDispute(d)
      if (!failFirst) await fail()
      await nightly()
      expect(await left()).toBe(400)
      return d
    }

    it.each([[true, true], [true, false], [false, true], [false, false]])("the next one is never off twice for good (names the dispute: %s, failed before the loss: %s)", async (linked, failFirst) => {
      const d = await inParts({ failFirst })
      expect(failedAlerts()).toHaveLength(1)
      expect(failedAlerts()[0]).toContain("If it names the dispute, it counts as the new payout and isn't taken off again.")
      expect(failedAlerts()[0]).toContain("If it doesn't, it is taken off as well")
      const again = refund(300, linked ? { dispute: d.id } : {})
      await hearRefund()
      await nightly()
      expect(await left()).toBe(linked ? 400 : 100)
      const check = alerts("Check this refund")
      expect(check).toHaveLength(linked ? 0 : 1)
      if (!linked) {
        expect(check[0]).toContain(`dispute ${d.id}`)
        expect(check[0]).toContain("It goes back by itself only if it fails, Paystack links it to a dispute")
      }
      expect(alerts("Refund recorded")).toHaveLength(0)
      // Paystack says later what it was.
      again.dispute = d.id
      await hearRefund()
      await nightly()
      expect(await left()).toBe(400)
      expect(alerts("Check this refund")).toHaveLength(linked ? 0 : 1)
      expect(notices()).toEqual([])
    })

    it("is the customer's own once the parts that name the dispute come to what we lost", async () => {
      const d = await inParts()
      refund(100)
      await hearRefund()
      // Of another amount, so it was never in doubt.
      expect([await left(), notices()]).toEqual([300, ["sent", "processed"]])
      refund(300)
      await hearRefund()
      expect([await left(), notices().length]).toEqual([0, 2])
      refund(300, { dispute: d.id })
      await hearRefund()
      await nightly()
      expect([await left(), notices().length]).toEqual([0, 3])
      expect(alerts("Check this refund")).toHaveLength(1)
    })

    it("leaves a refund made before the part that failed, and one the customer already heard of, as their own", async () => {
      const d = dispute(600)
      await hearDispute(d)
      refund(200)
      const parts = [refund(200, { status: "pending", dispute: d.id }), refund(400, { dispute: d.id })]
      lose(d, 600)
      await hearDispute(d)
      refund(200)
      await hearRefund()
      expect([await left(), notices()]).toEqual([0, ["sent", "processed", "sent", "processed"]])
      parts[0]!.status = "failed"
      await hearRefund()
      await nightly()
      expect([await left(), notices().length]).toEqual([0, 4])
      expect(alerts("Check this refund")).toHaveLength(0)
    })

    it("holds back every refund that could be the new part, when nothing tells them apart", async () => {
      await inParts()
      refund(300)
      refund(300)
      await hearRefund()
      await nightly()
      expect(await left()).toBe(0)
      expect(alerts("Check this refund")).toHaveLength(2)
      expect(notices()).toEqual([])
    })

    it("does the same when every part failed", async () => {
      await inParts({ both: true })
      expect(failedAlerts()[0]).toContain("If it doesn't, it is taken off as well")
      refund(300)
      await hearRefund()
      await nightly()
      expect(await left()).toBe(100)
      expect(alerts("Check this refund")).toHaveLength(1)
      expect(notices()).toEqual([])
      // Now the whole amount as well: that may be it just as much.
      refund(600)
      await hearRefund()
      await nightly()
      expect(await left()).toBe(0)
      expect(alerts("Check this refund")).toHaveLength(2)
      expect(notices()).toEqual([])
    })

    /** Named parts of these amounts. The first ones of `failing` have failed. */
    const partsOf = (d: FakeDispute, amounts: number[], failing: number) =>
      amounts.map((kes, i) => refund(kes, { status: i < failing ? "failed" : "processed", dispute: d.id }))
    const hearAll = async () => {
      for (const d of [...disputes]) await hearDispute(d)
      await hearRefund()
      await nightly()
    }
    const checks = () => alerts("Check this refund")
    const backs = () => alerts("If you already gave this back by hand, take it off again.")

    it.each([["long before", "older"], ["together", "older"], ["long before", "newer"], ["together", "newer"]])("another dispute's payout is never a new part of this one (settled %s, the other dispute is %s)", async (when, other) => {
      // 400 lost in two parts of 200. 200 lost and paid by a refund that names nothing. Then both parts fail, and the 400 is paid as a whole.
      const inOrder = other === "older" ? [dispute(200), dispute(400)] : [dispute(400), dispute(200)].reverse()
      const [small, big] = inOrder as [FakeDispute, FakeDispute]
      const parts = partsOf(big, [200, 200], 0)
      refund(200)
      lose(small, 200)
      lose(big, 400)
      if (when === "long before") await hearAll()
      for (const part of parts) part.status = "failed"
      if (when === "long before") await hearAll()
      refund(400)
      await hearAll()
      expect([await left(), notices()]).toEqual([400, []])
      expect(checks()).toHaveLength(0)
    })

    it.each([[true], [false]])("keeps three disputes on one payment apart (heard in between: %s)", async (between) => {
      const [first, second, third] = [dispute(100), dispute(200), dispute(300)]
      const parts = partsOf(third, [100, 200], 0)
      refund(100)
      refund(200)
      lose(first, 100)
      lose(second, 200)
      lose(third, 300)
      if (between) await hearAll()
      for (const part of parts) part.status = "failed"
      if (between) await hearAll()
      refund(300)
      await hearAll()
      expect([await left(), notices(), checks().length]).toEqual([400, [], 0])
    })

    it("asks ops, and tells the customer nothing, when a part goes out again while the dispute is open", async () => {
      const d = dispute(600)
      await hearDispute(d)
      partsOf(d, [300, 300], 1)
      const again = refund(300)
      await hearAll()
      expect([await left(), checks().length, notices()]).toEqual([100, 1, []])
      lose(d, 600)
      await hearAll()
      expect([await left(), checks().length, notices()]).toEqual([100, 1, []])
      again.dispute = d.id
      await hearAll()
      expect([await left(), notices(), alerts("Refund recorded").length]).toEqual([400, [], 0])
    })

    it.each([["lost", 100], ["won", 700]] as const)("stays in doubt while the dispute is open again, until it is %s", async (end, kes) => {
      const d = await inParts()
      refund(300)
      await hearAll()
      reopen(d)
      await hearAll()
      expect([await left(), checks().length, notices()]).toEqual([100, 1, []])
      if (end === "lost") lose(d, 600)
      else {
        win(d)
        // Paystack pays nothing out for a dispute we won.
        for (const r of refunds) if (r.dispute) r.status = "failed"
      }
      await hearAll()
      expect([await left(), notices()]).toEqual([kes, end === "won" ? ["processed"] : []])
    })

    it("stays in doubt when the dispute is lost without an amount", async () => {
      const d = dispute(600)
      partsOf(d, [300, 300], 1)
      refund(300)
      await hearAll()
      lose(d, null)
      await hearAll()
      expect([checks().length, notices()]).toEqual([1, []])
    })

    it("tells ops once when a refund they were asked to check fails, and when Paystack links it", async () => {
      const d = await inParts()
      const first = refund(300, { status: "pending" })
      await hearAll()
      expect(checks()[0]).toContain("Don't give anything back by hand before Paystack shows it as processed")
      first.status = "failed"
      await hearAll()
      await hearAll()
      expect([await left(), backs().length]).toEqual([400, 1])
      expect(backs()[0]).toContain("300 KES")
      expect(backs()[0]).toContain("failed")
      const second = refund(300)
      await hearAll()
      expect([await left(), checks().length, backs().length]).toEqual([100, 2, 1])
      second.dispute = d.id
      await hearAll()
      await hearAll()
      expect([await left(), backs().length, notices()]).toEqual([400, 2, []])
    })

    it("is silent about going back when a linked refund fails, as the dispute keeps the money", async () => {
      const d = await inParts()
      const again = refund(300, { status: "pending" })
      await hearAll()
      again.dispute = d.id
      await hearAll()
      again.status = "failed"
      await hearAll()
      expect([await left(), backs().length]).toEqual([400, 1])
    })

    it("three parts, two fail: each goes back when it is linked", async () => {
      const d = dispute(900)
      partsOf(d, [300, 300, 300], 2)
      lose(d, 900)
      const [x, y] = [refund(300), refund(300)]
      await hearAll()
      expect([await left(), checks().length, notices()]).toEqual([0, 2, []])
      y.dispute = d.id
      await hearAll()
      expect(await left()).toBe(0)
      x.dispute = d.id
      await hearAll()
      expect([await left(), notices()]).toEqual([100, []])
    })

    it("doesn't say it was taken off when nothing is left of the payment", async () => {
      const d = dispute(1000)
      partsOf(d, [500, 500], 1)
      lose(d, 1000)
      refund(500)
      await hearAll()
      expect([await left(), checks().length, notices()]).toEqual([0, 1, []])
      expect(checks()[0]).toContain("Nothing was taken off")
      expect(checks()[0]).not.toMatch(/(?<!Nothing )was taken off|give back by hand/)
    })

    it("goes back by itself as the payout of a second dispute, as the alert says", async () => {
      const d = await inParts()
      const second = dispute(300)
      refund(300)
      await hearAll()
      expect(checks()[0]).toContain(`dispute ${d.id}`)
      expect(checks()[0]).toContain("or it proves to be the payout of another dispute")
      lose(second, 300)
      await hearAll()
      expect([await left(), notices(), backs().length]).toEqual([100, [], 1])
    })

    it("doesn't say that the customer hasn't heard of a refund they know", async () => {
      const d = dispute(400)
      const parts = partsOf(d, [200, 200], 0)
      lose(d, 400)
      const own = refund(400)
      await hearAll()
      expect(notices()).toEqual(["sent", "processed"])
      for (const part of parts) part.status = "failed"
      refund(200)
      await hearAll()
      expect([await left(), notices().length]).toEqual([0, 2])
      const about = (r: FakeRefund) => checks().filter((text) => text.includes(`refund ${r.id} `))[0]
      expect(about(own)).toContain("already heard of it")
      expect(about(refunds[0]!)).toContain("because we haven't")
    })

    it.each([[400, true], [200, true], [300, false]])("two of three parts fail, and one refund of %s goes out: in doubt %s", async (kes, inDoubt) => {
      const d = dispute(600)
      partsOf(d, [200, 200, 200], 2)
      lose(d, 600)
      const one = refund(kes)
      await hearAll()
      expect([checks().length, notices().length > 0]).toEqual(inDoubt ? [1, false] : [0, true])
      if (!inDoubt) return
      one.dispute = d.id
      await hearAll()
      expect([await left(), notices()]).toEqual([400, []])
    })

    it.each(["before the part was made", "after the part was made, heard before it failed"])("a refund of the customer's own stays theirs (%s)", async (when) => {
      const d = dispute(600)
      const own = when.startsWith("before") ? refund(300) : null
      const [part] = partsOf(d, [300, 300], 0)
      if (!own) refund(300)
      lose(d, 600)
      await hearAll()
      part!.status = "failed"
      await hearAll()
      expect([await left(), checks().length, notices()]).toEqual([100, 0, ["sent", "processed"]])
    })

    it("a sum of parts of which one was replaced is the customer's own", async () => {
      const d = dispute(600)
      partsOf(d, [200, 200, 200], 2)
      lose(d, 600)
      refund(200, { dispute: d.id })
      refund(400)
      await hearAll()
      expect([await left(), checks().length, notices()]).toEqual([0, 0, ["sent", "processed"]])
    })

    it("says what happens when the replacement of a part fails as well", async () => {
      const d = dispute(600)
      partsOf(d, [300, 300], 1)
      refund(300, { dispute: d.id })
      lose(d, 600)
      await hearAll()
      expect(failedAlerts()).toHaveLength(1)
      expect(failedAlerts()[0]).toContain("already come to the amount we lost")
      expect(failedAlerts()[0]).toContain("If one of them fails too")
      expect(failedAlerts()[0]).toContain("If it doesn't, it is taken off as well")
    })

    it.each([["is another dispute's payout", 400], ["fails", 600]] as const)("a whole payout in doubt is clear once the part beside it %s", async (then, kes) => {
      const big = dispute(400)
      partsOf(big, [200, 200], 2)
      lose(big, 400)
      const other = then === "fails" ? null : dispute(200)
      const part = refund(200, { status: "pending" })
      refund(400)
      await hearAll()
      expect([await left(), checks().length, notices()]).toEqual([0, 2, []])
      if (other) lose(other, 200)
      else part.status = "failed"
      await hearAll()
      await nightly()
      expect([await left(), notices()]).toEqual([kes, []])
    })

    it("takes one refund of the whole amount for the payout when every part failed, as the alert says", async () => {
      await inParts({ both: true })
      expect(failedAlerts()[0]).toContain("If all parts fail and none went out again, a refund of the whole 600 KES counts as the payout and isn't taken off")
      refund(600)
      await hearRefund()
      await nightly()
      // The payout is known, so this one is the customer's own.
      refund(300)
      await hearRefund()
      await nightly()
      expect(await left()).toBe(100)
      expect(alerts("Check this refund")).toHaveLength(0)
      expect(notices()).toEqual(["sent", "processed"])
    })
  })

  it.each([[true], [false]])("P1: when we never held anything for the dispute, ops is told its payout failed (heard while it was pending: %s)", async (heard) => {
    const d = dispute(300)
    lose(d, 300)
    const payout = refund(300, { status: "pending" })
    archive(d)
    if (heard) await nightly()
    payout.status = "failed"
    await hearRefund()
    await nightly()
    expect(await left()).toBe(1000)
    expect(alerts("Check this chargeback")).toHaveLength(1)
    expect(alerts("Check this chargeback")[0]).toContain(String(d.id))
  })

  it("P1: a dispute we saw won stays won after Paystack archives it, whatever refund fails later", async () => {
    const d = dispute(300)
    await hearDispute(d)
    win(d)
    await hearDispute(d)
    archive(d)
    alertOpsFinance.mockClear()
    const r = refund(300, { status: "pending" })
    await hearRefund()
    expect(await left()).toBe(700)
    r.status = "failed"
    await hearRefund()
    expect(await left()).toBe(1000)
    expect(alerts("Check this")).toHaveLength(0)
  })

  it("P2: lost without an amount, two refunds that could be the payout are both held, and the customer hears of neither", async () => {
    const d = dispute(600)
    await hearDispute(d)
    refund(300)
    refund(600)
    lose(d, null)
    await hearDispute(d)
    await nightly()
    expect(await left()).toBe(0)
    expect(notices()).toEqual([])
    expect(alerts("names no amount")).toHaveLength(1)
  })

  it("P2: a new refund of the same amount doesn't take the place of a payout we already know", async () => {
    const first = dispute(100)
    await hearDispute(first)
    refund(100)
    await hearRefund()
    lose(first, 100)
    await hearDispute(first)
    const second = dispute(800)
    await hearDispute(second)
    refund(100)
    await hearRefund()
    lose(second, 100)
    await hearDispute(second)
    await nightly()
    expect(await left()).toBe(800)
    expect(notices()).toEqual([])
  })

  it("P2: a refund that names an archived dispute is its payout, although we last heard that we won it", async () => {
    const d = dispute(null)
    await hearDispute(d)
    win(d)
    await hearDispute(d)
    reopen(d)
    refund(500, { dispute: d.id })
    lose(d, null)
    archive(d)
    await nightly()
    expect(await left()).toBe(500)
    expect(notices()).toEqual([])
  })

  it.each([["lost"], ["won"]])("P5: a refund larger than the open dispute isn't told to the customer until the dispute is %s", async (result) => {
    const d = dispute(300)
    await hearDispute(d)
    refund(600)
    await hearRefund()
    await nightly()
    expect(await left()).toBe(100)
    expect(notices()).toEqual([])
    if (result === "lost") lose(d, 600)
    else win(d)
    await hearDispute(d)
    await nightly()
    expect(await left()).toBe(400)
    expect(notices()).toEqual(result === "lost" ? [] : ["processed"])
  })

  if (kind === "wallet") {
    it("P3: a refund that a webhook already failed isn't called sent", async () => {
      createRefund.mockImplementation(async (input: { reference: string; amountKes: number }) => {
        const r = refund(input.amountKes, { merchant_note: `${input.reference}: x`, status: "failed" })
        await hearRefund()
        return { id: r.id, status: "pending" }
      })
      const result = await refundCredit({ orgId, amountKes: 400, reason: "x", opsEmail: "o@x" })
      expect(await left()).toBe(1000)
      expect(result).toMatchObject({ rejected: 1, unconfirmed: 0 })
      expect(notices()).toEqual(["delayed"])
    })

    const unsentRefund = async () => {
      vi.spyOn(console, "error").mockImplementation(() => {})
      createRefund.mockRejectedValue(new TypeError("fetch failed"))
      const { refundIds } = await refundCredit({ orgId, amountKes: 200, reason: "x", opsEmail: "o@x" })
      await prisma.refund.update({ where: { id: refundIds[0]! }, data: { created_at: new Date(Date.now() - 2 * 3_600_000) } })
    }

    it("P4: an unsent refund is released although a chargeback on the payment was paid out", async () => {
      await unsentRefund()
      const d = dispute(300)
      await hearDispute(d)
      lose(d, 300)
      refund(300)
      await hearDispute(d)
      expect(await left()).toBe(500)
      expect(await reconcileUnsentRefunds()).toEqual({ released: 1 })
      expect(await left()).toBe(700)
    })

    it("P4: one that can't be released yet is alerted once", async () => {
      await unsentRefund()
      refund(200)
      for (let i = 0; i < 2; i++) expect(await reconcileUnsentRefunds()).toEqual({ released: 0 })
      expect(await left()).toBe(800)
      expect(alerts("Check this refund")).toHaveLength(1)
    })
  }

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
   * Random lives of one 1000 KES payment. `off` is worked out without our code, from what happened at Paystack: live
   * refunds of their own, and what open and lost disputes claim. That includes what Paystack had said of a dispute before
   * it archived it, and a payout that failed is still owed. Events get lost, repeated and mixed up, and runs overlap with
   * answers of different ages; one nightly run puts the rest right.
   *
   * Only what Paystack never told us may differ, per dispute (`doubts`), by no more than the amount in doubt, and only
   * if ops was told about that very dispute. The customer hears of their own refunds only, and of each stage once.
   * Rerun one failure with MONEY_SEED=<seed>; MONEY_RUNS=<n> runs more, from MONEY_FROM=<seed>.
   */
  it("random disputes and refunds always end on the right total", { timeout: 3_600_000 }, async () => {
    const first = Number(process.env.MONEY_SEED ?? process.env.MONEY_FROM ?? 1)
    const runs = process.env.MONEY_SEED ? 1 : Number(process.env.MONEY_RUNS ?? 50)
    const seen = { more: 0, less: 0, again: 0, whileOpen: 0, two: 0 }
    vi.spyOn(console, "error").mockImplementation(() => {})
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
      const where = () => `seed ${seed}\n${log.join("\n")}\n${alerts("").join("\n")}`
      const claims = new Map<FakeDispute, number>()
      /** The most each dispute was ever about. */
      const most = new Map<FakeDispute, number>()
      const claim = (d: FakeDispute, kes: number) => {
        claims.set(d, kes)
        most.set(d, Math.max(most.get(d) ?? 0, d.refund_amount === null ? 1000 : kes))
      }
      const payouts = new Map<FakeRefund, FakeDispute>()
      const live = (r: FakeRefund) => r.status !== "failed"
      const isOpen = (d: FakeDispute) => d.status === "awaiting-merchant-feedback"
      const isArchived = (d: FakeDispute) => d.status === "archived"
      const results = new Map<FakeDispute, "won" | "lost">()
      const reopened = new Set<FakeDispute>()
      /** The most each dispute was about before it was lost. */
      const opened = new Map<FakeDispute, number>()
      const told: { stage: string; about: Set<FakeRefund> }[] = []
      onNotice = async ({ stage, amountKes }) => {
        const rows = await prisma.refund.findMany({ where: { org_id: orgId, amount_kes: amountKes } })
        // One of ours that Paystack turned down, or whose answer got lost.
        if (rows.some((row) => row.reference.startsWith("adm-refund-") && !row.provider_refund_id)) return
        const named = refunds.filter((r) => rows.some((row) => row.provider_refund_id === String(r.id) || r.merchant_note?.startsWith(`${row.reference}:`)))
        // Nothing tells two refunds of one amount apart, unless they name a dispute.
        told.push({ stage, about: new Set(refunds.filter((r) => named.includes(r) || (!r.dispute && named.some((n) => !n.dispute && n.amount === r.amount)))) })
      }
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
          results.set(d, "won")
          log.push(`won ${d.id}`)
        } else {
          const claimed = claims.get(d)!
          const larger = claimed < 1000 && rand(4) === 0
          const kes = larger ? claimed + 100 * (1 + rand((1000 - claimed) / 100)) : rand(2) ? claimed : 100 * (1 + rand(claimed / 100))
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
          results.set(d, "lost")
          opened.set(d, most.get(d)!)
          claim(d, kes)
          log.push(`lost ${d.id} for ${kes}${d.refund_amount === null ? ", no amount" : ""}`)
          tell(aboutRefund)
        }
        tell(aboutDispute(d))
      }
      /** Our own refund tool. Paystack takes it, turns it down, or takes it and the answer gets lost. */
      const sendOurs = async (kes: number) => {
        const how = rand(4)
        createRefund.mockImplementation(async (input: { reference: string; amountKes: number }) => {
          if (how === 0) throw new PaystackError("no", 400, null)
          const r = refund(input.amountKes, { status: "pending", merchant_note: `${input.reference}: x` })
          log.push(`our refund ${r.id} of ${input.amountKes}${how === 1 ? ", answer lost" : ""}`)
          tell(aboutRefund)
          if (how === 1) throw new TypeError("fetch failed")
          return { id: r.id, status: "pending" }
        })
        await slowRun.run({ read: -1, until: Promise.resolve() }, async () => {
          await refundCredit({ orgId, amountKes: kes, reason: "x", opsEmail: "o@x" }).catch((error) => {
            if (!(error instanceof RangeError)) throw error
          })
        })
      }

      /** Paystack sends a part that failed again, and this time doesn't say which dispute it is for. Or only later. */
      const sentAgain = new Set<FakeRefund>()
      const sendAgain = async (r: FakeRefund) => {
        const d = payouts.get(r)
        if (!d || sentAgain.has(r) || live(r) || !r.dispute || !dated || d.refund_amount === null || r.amount / 100 >= claims.get(d)!) return
        const again = refund(r.amount / 100, { status: rand(2) ? "processed" : "pending" })
        payouts.set(again, d)
        sentAgain.add(r)
        seen.again++
        if (isOpen(d)) seen.whileOpen++
        log.push(`refund ${r.id} sent again as ${again.id}, naming nothing`)
        tell(aboutRefund)
        if (rand(3) === 0) {
          await deliver(2)
          again.dispute = d.id
          log.push(`refund ${again.id} now names ${d.id}`)
          tell(aboutRefund)
        }
      }
      // Too rare by chance, so every third life starts with a dispute paid in parts, of which one or both fail.
      if (seed % 3 === 0) {
        dated = true
        const d = dispute(100 * (2 + rand(8)))
        const kes = d.refund_amount! / 100
        claim(d, kes)
        log.push(`dated after all, dispute ${d.id} for ${kes}, to be paid in parts`)
        tell(aboutDispute(d))
        if (rand(2) && kes < 1000) {
          refund(100, { status: "pending" })
          log.push("and a refund of 100")
          tell(aboutRefund)
        }
        await deliver(rand(3))
        // Half of them have a second dispute, paid out by a refund that may look like one of those parts.
        let other: FakeDispute | null = null
        if (kes < 1000 && rand(2)) {
          other = dispute(100 * (1 + rand((1000 - kes) / 100)))
          claim(other, other.refund_amount! / 100)
          seen.two++
          log.push(`dispute ${other.id} for ${other.refund_amount! / 100}`)
          tell(aboutDispute(other))
          if (rand(3) === 0) await settle(other)
        }
        const parts = [100 * (1 + rand(kes / 100 - 1))]
        parts.push(kes - parts[0]!)
        const made = parts.map((part) => refund(part, { status: "pending", dispute: d.id }))
        for (const part of made) payouts.set(part, d)
        log.push(`parts ${made.map((part) => `${part.id} of ${part.amount / 100}`).join(", ")}`)
        const fail = async () => {
          for (const part of made.slice(0, 1 + Number(rand(4) === 0))) {
            part.status = "failed"
            log.push(`part ${part.id} failed`)
          }
          tell(aboutRefund)
          await deliver(rand(3))
        }
        const failFirst = rand(2) === 0
        if (failFirst) {
          await fail()
          if (rand(2)) for (const part of made) await sendAgain(part)
        }
        lose(d, kes)
        results.set(d, "lost")
        opened.set(d, most.get(d)!)
        log.push(`lost ${d.id} for ${kes}`)
        tell(aboutDispute(d))
        await deliver(rand(3))
        if (!failFirst) await fail()
        if (other && isOpen(other) && rand(2)) await settle(other)
        for (const part of made) await sendAgain(part)
      }

      // Half of those stay short: later disputes often take all that is left, and then a mistake doesn't show.
      for (let step = seed % 6 === 0 ? 7 : 0; step < 9; step++) {
        const open = disputes.filter(isOpen)
        const roll = rand(7)
        if (roll <= 1 && disputes.length < 3) {
          const kes = rand(2) ? 1000 : 100 * (1 + rand(9))
          const d = dispute(kes === 1000 && rand(2) ? null : kes)
          claim(d, kes)
          log.push(`dispute ${d.id} for ${d.refund_amount === null ? "all" : kes}`)
          tell(aboutDispute(d))
        } else if (roll === 2) {
          // Paystack refuses to refund more than is left.
          const room = 1000 - refunds.filter(live).reduce((sum, r) => sum + r.amount / 100, 0)
          if (room >= 100) {
            const kes = 100 * (1 + rand(room / 100))
            if (kind === "wallet" && rand(3) === 0) await sendOurs(kes)
            else {
              const r = refund(kes, { status: "pending" })
              log.push(`refund ${r.id} of ${kes}`)
              tell(aboutRefund)
            }
          }
        } else if (roll === 3) {
          const r = refunds.find((x) => x.status === "pending")
          if (r) {
            r.status = rand(2) ? "failed" : "processed"
            log.push(`refund ${r.id} ${r.status}`)
            tell(aboutRefund)
            if (rand(3)) await sendAgain(r)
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
            reopened.add(d)
            results.delete(d)
            claim(d, d.refund_amount === null ? 1000 : d.refund_amount / 100)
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
      const off = sum(refunds.filter((r) => live(r) && !payouts.has(r))) + disputes.reduce((total, d) => total + (results.get(d) === "won" ? 0 : claims.get(d)!), 0)
      /** All its parts failed, and a refund of the customer's own is of exactly the whole amount: that one looks like the payout. */
      const looksPaidWhole = (d: FakeDispute) => {
        const paid = refunds.filter((r) => payouts.get(r) === d)
        return paid.some((r) => !live(r) && r.dispute) && !paid.some((r) => live(r) && r.dispute) && refunds.some((x) => live(x) && !x.dispute && !x.merchant_note && !payouts.has(x) && x.amount / 100 === claims.get(d))
      }
      /** What Paystack left us unable to know about one dispute, and by how much our total may differ for it. */
      const doubts = disputes.flatMap((d) => {
        const paid = refunds.filter((r) => payouts.get(r) === d)
        const isUnheard = isArchived(d) && !heardResult.has(d.id)
        const twin = (r: FakeRefund, ok: (x: FakeRefund) => boolean) => refunds.some((x) => x !== r && !x.dispute && !x.merchant_note && x.amount === r.amount && payouts.get(x) !== d && ok(x))
        let more = 0
        let less = 0
        /** Set when only these explain what is held too long: then ops has to be asked about one of them. */
        let again: FakeRefund[] = []
        // Never heard how it ended: won, or lost for less, and we still hold it. Or its payout failed, and we never held it.
        if (isUnheard) {
          more = most.get(d)!
          less = sum(paid.filter((r) => !live(r))) + Math.max(0, claims.get(d)! - sum(paid))
        } else if (results.get(d) === "lost") {
          // Lost for an amount nobody names, and no refund that is paid names the dispute.
          if (d.refund_amount === null && paid.some((r) => !r.dispute)) more = most.get(d)!
          // A part that failed went out again without naming the dispute: it came off as well.
          if (paid.some((r) => !live(r) && r.dispute)) {
            const unnamed = paid.filter((r) => live(r) && !r.dispute)
            if (more === 0) again = unnamed
            more = Math.max(more, sum(unnamed))
          }
          if (looksPaidWhole(d)) less = claims.get(d)!
          // One refund of that amount failed and another went out: either can be the payout.
          if (paid.some((r) => live(r) && !r.dispute && twin(r, (x) => !live(x)))) {
            again = []
            more = Math.max(more, claims.get(d)!)
          }
          // Lost for more than it opened with, which only the refund that failed said, and nobody says that was the payout.
          if (d.refund_amount === null && paid.some((r) => !live(r) && !r.dispute)) less = Math.max(0, claims.get(d)! - opened.get(d)!)
          if (paid.some((r) => !live(r) && twin(r, live))) less += sum(paid.filter((r) => !live(r)))
        }
        return more || less ? [{ d, more, less, again }] : []
      })
      const right = Math.max(0, 1000 - off)
      const ours = await left()
      if (ours !== right) {
        const isMore = ours < right
        seen[isMore ? "more" : "less"]++
        const able = doubts.filter((x) => (isMore ? x.more : x.less) > 0)
        const room = able.reduce((total, x) => total + (isMore ? x.more : x.less), 0)
        expect(Math.abs(ours - right), `left ${ours} of ${right}, ${where()}`).toBeLessThanOrEqual(room)
        // We heard that we won it, and then nothing of it being opened again until it was archived: there is nothing to tell.
        const isAsked = (r: FakeRefund) => alerts("Check this refund").some((text) => text.includes(`refund ${r.id} `))
        const isTold = ({ d, again }: { d: FakeDispute; again: FakeRefund[] }) =>
          isMore && again.length > 0 ? again.some(isAsked) :
          (!isMore && reopened.has(d) && !heardResult.has(d.id)) ||
          alerts("Check this chargeback").some((text) => text.includes(`dispute ${d.id}`)) ||
          (isMore && refunds.some((r) => isAsked(r) && (payouts.get(r) === d || !r.dispute)))
        expect(able.some(isTold), `ops wasn't told, left ${ours} of ${right}, ${where()}`).toBe(true)
      }
      expect(alerts("keeps changing"), where()).toHaveLength(0)

      // Each notice has to be about a refund of the customer's own, and no two of one stage about the same.
      const mayTell = (r: FakeRefund) => !payouts.has(r) || (!r.dispute && looksPaidWhole(payouts.get(r)!)) || (!r.dispute && isArchived(payouts.get(r)!) && !heardResult.has(payouts.get(r)!.id))
      for (const stage of ["sent", "processed", "delayed"]) {
        const taken = new Map<FakeRefund, Set<FakeRefund>>()
        const place = (about: Set<FakeRefund>, tried = new Set<FakeRefund>()): boolean => {
          for (const r of about) {
            if (tried.has(r) || !mayTell(r)) continue
            tried.add(r)
            const other = taken.get(r)
            if (!other || place(other, tried)) {
              taken.set(r, about)
              return true
            }
          }
          return false
        }
        for (const notice of told.filter((n) => n.stage === stage)) {
          expect(place(notice.about), `"${stage}" about ${[...notice.about].map((r) => r.id).join("/") || "no refund"}, ${where()}`).toBe(true)
        }
      }
      await nightly()
      expect(await left(), `second night, ${where()}`).toBe(ours)
    }
    if (runs > 50) console.log(`${kind}: ${runs} lives from seed ${first}, Paystack left us unable to know in ${seen.more + seen.less}: ${seen.more} held more, ${seen.less} less. ${seen.again} parts sent again, ${seen.whileOpen} while the dispute was open. ${seen.two} with a second dispute beside the parts`)
  })
})
