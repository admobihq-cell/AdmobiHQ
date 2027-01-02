import type { Payment, Prisma } from "@prisma/client"

import { recordOnlineMoney, standingText, type DocumentStanding } from "@/lib/billing/documents"
import { availableKes, lockOrg } from "@/lib/payments/funding"
import { alertOpsFinance } from "@/lib/payments/money-notify"
import { fromSubunit, paystackGet, paystackPage, type PaystackRefund } from "@/lib/payments/paystack"
// refunds.ts uses this file too. Both only call each other from inside functions, so the circle is harmless.
import { matchPayouts, payoutKey, syncPaymentMoney, UNDO_BY_HAND } from "@/lib/payments/refunds"
import { prisma } from "@/lib/prisma"

export type PaystackDispute = {
  id: number
  status?: string
  resolution?: string | null
  refund_amount?: number | null
  createdAt?: string
  transaction?: { id?: number; reference?: string; amount?: number }
  /** Ours, set by `knownResults`: Paystack archived it without a result, and `resolution` is what we know from before. */
  isRecalled?: true
}

/** Everything Paystack holds on one payment as we last read it, and what it had said about each dispute until then. */
export type Snapshot = { items: PaystackRefund[]; disputes: PaystackDispute[]; results: DisputeResults }
type DisputeResult = { resolution: string | null; refund_amount: number | null }
type DisputeResults = { count: number; last: Map<number, DisputeResult> }

/** What a dispute means for the money. Paystack archives old ones: without a result, that tells us nothing new. */
export function disputeState(dispute: PaystackDispute): "open" | "won" | "lost" | "unknown" {
  if (dispute.status === "archived" && !dispute.resolution) return "unknown"
  if (dispute.status !== "resolved" && dispute.status !== "archived") return "open"
  return dispute.resolution === "declined" ? "won" : "lost"
}

/** Ledger references for one dispute. The payment reference is in it so refund import can find it. */
export const disputePrefix = (paymentReference: string) => `ps-dispute-${paymentReference}-`
const disputeReference = (paymentReference: string, disputeId: number) => `${disputePrefix(paymentReference)}${disputeId}`

const roundKes = (value: number) => Math.round(value * 100) / 100

/** Every ledger row, oldest first, that disputes wrote for one payment: on its invoice, or else in the wallet. */
export async function disputeRows(
  tx: Prisma.TransactionClient,
  payment: Pick<Payment, "reference" | "billing_document_id">,
): Promise<{ disputeId: number; reference: string; amountKes: number }[]> {
  const startsWith = disputePrefix(payment.reference)
  const rows =
    payment.billing_document_id === null
      ? (await tx.walletTransaction.findMany({ where: { reference: { startsWith } }, orderBy: { id: "asc" }, select: { reference: true, amount_kes: true } })).map((r) => ({ key: r.reference!, amount: r.amount_kes }))
      : (await tx.billingDocumentPayment.findMany({ where: { provider_ref: { startsWith } }, orderBy: { id: "asc" }, select: { provider_ref: true, amount_kes: true } })).map((r) => ({ key: r.provider_ref!, amount: r.amount_kes }))
  return rows.map((r) => ({ disputeId: Number.parseInt(r.key.slice(startsWith.length), 10), reference: r.key, amountKes: Number(r.amount) }))
}

/** What each dispute has taken off for the payment and not given back. */
export function heldByDispute(rows: { disputeId: number; amountKes: number }[]): Map<number, number> {
  const held = new Map<number, number>()
  for (const row of rows) held.set(row.disputeId, roundKes((held.get(row.disputeId) ?? 0) - row.amountKes))
  return held
}

const resultKey = (reference: string) => `${reference}-result`

/** What Paystack said about each dispute on this payment, from the audit log: archiving makes it forget. */
export async function disputeResults(tx: Prisma.TransactionClient, payment: Payment): Promise<DisputeResults> {
  const startsWith = disputePrefix(payment.reference)
  const events = await tx.auditEvent.findMany({
    where: { org_id: payment.org_id, entity_type: "refund", entity_id: { startsWith, endsWith: resultKey("") } },
    orderBy: { id: "asc" },
    select: { entity_id: true, metadata: true },
  })
  return { count: events.length, last: new Map(events.map((e) => [Number.parseInt(e.entity_id!.slice(startsWith.length), 10), e.metadata as DisputeResult])) }
}

/**
 * Archived disputes with the result they had. One we never heard was lost still was if a refund names it, for what
 * those refunds come to. Any other stays unknown.
 */
export function knownResults(disputes: PaystackDispute[], items: PaystackRefund[], results: DisputeResults): PaystackDispute[] {
  return disputes.map((d) => {
    if (disputeState(d) !== "unknown") return d
    const last = results.last.get(d.id)
    const wasWon = last?.resolution === "declined"
    if (last?.resolution && !wasWon) return { ...d, ...last, isRecalled: true }
    // Also when we last heard that we won: it was opened again since, as Paystack only pays out what we lose.
    if (items.some((item) => item.dispute === d.id)) return { ...d, resolution: "merchant-accepted", refund_amount: null, isRecalled: true }
    return wasWon ? { ...d, ...last, isRecalled: true } : d
  })
}

/**
 * True the first time only. Paystack repeats itself and the nightly run reads 30 days, so the audit log remembers.
 */
export async function firstTime(payment: { org_id: number }, key: string, summary: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await lockOrg(tx, payment.org_id)
    if (await tx.auditEvent.findFirst({ where: { entity_type: "refund", entity_id: key }, select: { id: true } })) return false
    await tx.auditEvent.create({
      data: { app: "api", actor_type: "system", action: "update", entity_type: "refund", entity_id: key, org_id: payment.org_id, summary },
    })
    return true
  })
}

/**
 * charge.dispute.* webhooks: a payer asked their bank for the money back (a chargeback).
 * The event is only a trigger: everything Paystack holds on that payment is read again by `syncPaymentMoney`.
 */
export async function handleDisputeEvent(event: string, data: Record<string, unknown>): Promise<void> {
  const disputeId = Number(data.id)
  if (!Number.isSafeInteger(disputeId) || disputeId <= 0) {
    console.warn(`[disputes] ${event} without a dispute id`)
    return
  }
  const dispute = await paystackGet<PaystackDispute>(`/dispute/${disputeId}`)
  const payment = await disputedPayment(dispute)
  if (payment) await syncPaymentMoney(payment, { disputeId, isNew: event === "charge.dispute.create" })
}

/** The payment a dispute is on, if it is one of ours. */
async function disputedPayment(dispute: PaystackDispute): Promise<Payment | null> {
  const reference = dispute.transaction?.reference
  const payment = reference ? await prisma.payment.findUnique({ where: { reference } }) : null
  if (!payment) console.warn(`[disputes] dispute ${dispute.id} is for a payment we don't have (${reference ?? "no reference"})`)
  return payment
}

/**
 * Every dispute on one payment, as Paystack has them now. `known` are ids a webhook named, we hold money for or a refund
 * names: any the list leaves out is read by itself. Throws if Paystack can't be read, as guessing that there is no
 * dispute would take the money off twice.
 */
export async function readDisputes(payment: Payment, transactionId: bigint | number, known: number[]): Promise<PaystackDispute[]> {
  const { data } = await paystackPage<PaystackDispute>(`/dispute?transaction=${transactionId}&perPage=100`)
  const found = new Map(data.map((d) => [d.id, d]))
  for (const id of known) if (!found.has(id)) found.set(id, await paystackGet<PaystackDispute>(`/dispute/${id}`))
  return [...found.values()].filter((d) => d.transaction?.reference === payment.reference)
}

/**
 * Nightly: every Paystack dispute of the last `days` days, so a webhook that never arrived
 * (Paystack stops retrying after 72 h) still debits or credits. Returns how many payments changed.
 * ponytail: first 100 only; page through `meta` if disputes ever run past that in a month.
 */
export async function reconcileDisputes(days = 30): Promise<{ applied: number }> {
  const from = new Date(Date.now() - days * 86_400_000).toISOString()
  const { data } = await paystackPage<PaystackDispute>(`/dispute?from=${encodeURIComponent(from)}&perPage=100`)
  const onePerPayment = new Map(data.map((d) => [d.transaction?.reference, d]))
  let applied = 0
  for (const dispute of onePerPayment.values()) {
    try {
      const payment = await disputedPayment(dispute)
      if (payment && (await syncPaymentMoney(payment, { disputeId: dispute.id })).changed) applied += 1
    } catch (error) {
      console.error(`[disputes] reconcile dispute ${dispute.id} failed:`, error)
    }
  }
  return { applied }
}

/** In the audit log when a dispute opened without naming an amount: the whole payment is at stake, whatever it could take. */
const wholeKey = (reference: string) => `${reference}-whole`

export const archivedKey = (paymentReference: string, disputeId: number) => `${disputeReference(paymentReference, disputeId)}-archived`

/**
 * Brings the ledger in line with what one dispute says now. Called by `syncPaymentMoney`. True when it wrote a ledger row,
 * or when another run has heard newer news of a dispute since this answer was asked for: then it is read again.
 */
export async function applyDispute(payment: Payment, dispute: PaystackDispute, snapshot: Snapshot, isNew: boolean): Promise<boolean> {
  let outcome: DisputeOutcome | null = null
  if (disputeState(dispute) !== "unknown") {
    outcome = await prisma.$transaction(async (tx) => {
      await lockOrg(tx, payment.org_id)
      return settleDispute(tx, payment, dispute, snapshot)
    })
    if (!outcome) return true
    await reportDispute(payment, dispute, outcome, isNew)
  }
  if (dispute.status === "archived" && (dispute.isRecalled || !dispute.resolution)) {
    const heldKes = heldByDispute(await disputeRows(prisma, payment)).get(dispute.id) ?? 0
    const title = `Check this chargeback: ${heldKes} KES on ${payment.reference} (org #${payment.org_id})`
    if (heldKes > 0 && (await firstTime(payment, archivedKey(payment.reference, dispute.id), title))) {
      await alertOpsFinance({
        title,
        body: `Paystack archived dispute ${dispute.id} without saying how it ended, so ${heldKes} KES stays off ${payment.billing_document_id === null ? "the org's balance" : "the invoice"} for it. See in the Paystack dashboard if we lost it. If we won, give the money back by hand.`,
        email: true,
      })
    }
  }
  return Boolean(outcome && (outcome.debited || outcome.reversed))
}

export type DisputeOutcome = NonNullable<Awaited<ReturnType<typeof settleDispute>>>

/**
 * The ledger side of one dispute whose state we know. The caller holds `lockOrg`. Null: our answer from Paystack may be
 * older than what another run already acted on, so nothing was done.
 *
 * The disputed amount comes off the org's balance as soon as the dispute opens, so the
 * advertiser can't spend or refund money the bank may take back. It goes back on only if
 * Paystack resolves the dispute in our favour (`declined`); any other outcome keeps it off. A dispute
 * accepted for less than was taken gives the difference back, and one the bank reopens is taken again.
 * A dispute on a payment for an invoice works the same way on that invoice, and never touches the balance.
 * What is off for a dispute never passes the payment minus its live refunds and what other disputes hold.
 * What we had already taken off as a refund that proves to be its payout counts as off for the dispute, so it goes back once.
 * Idempotent: each run writes only what is missing between the ledger and what the dispute says now.
 */
export async function settleDispute(tx: Prisma.TransactionClient, payment: Payment, dispute: PaystackDispute, snapshot: Snapshot) {
  const disputeId = dispute.id
  const state = disputeState(dispute)
  const reference = disputeReference(payment.reference, disputeId)
  const accepted = state === "lost"
  const weWon = state === "won"
  const paymentKes = Number(payment.amount_kes)
  const namesAmount = Boolean(dispute.refund_amount)
  const documentId = payment.billing_document_id
  const { results } = snapshot
  if ((await disputeResults(tx, payment)).count !== results.count) return null
  const remember = (key: string, summary: string, metadata?: Prisma.InputJsonObject) =>
    tx.auditEvent.create({
      data: { app: "api", actor_type: "system", action: "update", entity_type: "refund", entity_id: key, org_id: payment.org_id, summary, ...(metadata ? { metadata } : {}) },
    })
  const last = results.last.get(disputeId)
  const result = { resolution: state === "open" ? null : (dispute.resolution ?? "merchant-accepted"), refund_amount: dispute.refund_amount ?? null }
  if (!dispute.isRecalled && (!last || last.resolution !== result.resolution || last.refund_amount !== result.refund_amount)) {
    await remember(resultKey(reference), `Chargeback on ${payment.reference} is ${state}`, result)
    results.last.set(disputeId, result)
    results.count += 1
  }
  const match = await matchPayouts(tx, payment, snapshot)
  const payout = match.paidOut(dispute)
  if (accepted) for (const item of match.toNote(dispute)) await remember(payoutKey(item.id), `Paystack refund ${item.id} paid out the chargeback on ${payment.reference}`, { disputes: [disputeId] })
  // A partial dispute names its amount, or its payouts do once it is lost; otherwise the whole payment is at stake.
  // Never more than was paid.
  const wholeKes = fromSubunit(dispute.transaction?.amount || 0) || paymentKes
  const claimedKes = namesAmount ? fromSubunit(dispute.refund_amount!) : accepted && payout.count ? 0 : wholeKes
  const disputedKes = Math.min(Math.max(claimedKes, payout.kes), paymentKes)
  const all = await disputeRows(tx, payment)
  const rows = all.filter((row) => row.disputeId === disputeId)
  const existing = rows.find((row) => row.reference === reference)
  const takenKes = heldByDispute(rows).get(disputeId) ?? 0
  const othersKes = [...heldByDispute(all)].reduce((total, [id, kes]) => (id === disputeId ? total : total + Math.max(0, kes)), 0)
  const refunds = (
    await tx.refund.findMany({ where: { payment_id: payment.id, status: { not: "failed" } }, select: { amount_kes: true, reference: true } })
  ).map((r) => ({ kes: Number(r.amount_kes), reference: r.reference }))
  // First heard of once it was lost, and a refund of another amount is there: nobody can tell if that paid it out, so ops checks.
  const unsure = accepted && rows.length === 0 && !payout.count && refunds.some((r) => r.reference.startsWith("ps-refund-"))
  // When Paystack names no amount, a dispute we know keeps the most it ever took, or the whole payment if it opened that
  // way. While it is open, a smaller amount named later doesn't give any back: only the outcome does.
  let total = 0
  const mostKes = rows.reduce((most, row) => Math.max(most, (total = roundKes(total - row.amountKes))), 0)
  const isWhole =
    existing && !namesAmount && (await tx.auditEvent.findFirst({ where: { entity_type: "refund", entity_id: wholeKey(reference) }, select: { id: true } }))
  const namedKes = existing && !namesAmount && !isWhole && !(accepted && payout.count) ? mostKes : disputedKes
  const atStakeKes = (accepted || weWon ? namedKes : Math.max(namedKes, mostKes)) - payout.recordedKes
  // The payer can't get back more than they paid, so what refunds and other disputes took isn't at stake again.
  const roomKes = roundKes(paymentKes - refunds.reduce((sum, r) => sum + r.kes, 0) - othersKes)
  const debitKes = roundKes(Math.max(0, Math.min(atStakeKes, roomKes)))
  // What should be off the balance, against what is.
  const owedKes = weWon ? 0 : debitKes
  // A dispute first seen after we won it still gets both rows, so the ledger shows what happened.
  const opening = !existing && debitKes > 0
  const changeKes = roundKes(owedKes - (opening ? debitKes : takenKes))
  // Lost, but neither the dispute nor a refund says for how much, and more of the payment is left.
  const unnamed = accepted && !namesAmount && !payout.count && owedKes < roomKes
  if (opening && !namesAmount && !(accepted && payout.count)) {
    await remember(wholeKey(reference), `Chargeback on the whole of ${payment.reference}`)
  }
  if (!opening && changeKes === 0) {
    return { amountKes: 0, debited: false, reversed: false, won: weWon, availableAfter: 0, document: null, unsure, unnamed, owedKes, othersKes, countedKes: 0, wasAsked: false }
  }
  const row = (rowReference: string, amountKes: number, description: string) => ({
    org_id: payment.org_id,
    kind: "adjustment",
    amount_kes: amountKes,
    provider: "paystack",
    reference: rowReference,
    description,
    occurred_at: new Date(),
  })
  const data = opening ? [row(reference, -debitKes, `Chargeback disputed on payment ${payment.reference}`)] : []
  if (changeKes !== 0) {
    const reversal = `${reference}-reversal`
    const used = rows.some((r) => r.reference === reversal)
    data.push(
      row(
        weWon && !used ? reversal : `${reference}-${rows.length + 1}`,
        -changeKes,
        weWon
          ? `Chargeback on payment ${payment.reference} resolved in Admobi's favour`
          : changeKes > 0
            ? `Chargeback ${takenKes > 0 ? "raised" : "reopened"} on payment ${payment.reference}`
            : `Chargeback on payment ${payment.reference} settled for less`,
      ),
    )
  }
  let document: DocumentStanding | null = null
  if (documentId === null) await tx.walletTransaction.createMany({ data })
  else {
    for (const entry of data) {
      document = await recordOnlineMoney(tx, documentId, {
        providerRef: entry.reference,
        amountKes: entry.amount_kes,
        channel: payment.channel,
        reference: payment.reference,
        at: entry.occurred_at,
        note: entry.description,
      })
    }
  }
  return {
    amountKes: opening ? debitKes : Math.abs(changeKes),
    debited: opening || changeKes > 0,
    reversed: changeKes < 0,
    won: weWon,
    availableAfter: documentId === null ? await availableKes(tx, payment.org_id) : 0,
    document,
    unsure,
    unnamed,
    owedKes,
    othersKes,
    countedKes: payout.recordedKes,
    wasAsked: payout.wasAsked,
  }
}

/** Tells ops what `settleDispute` did. After the commit. */
export async function reportDispute(payment: Payment, dispute: PaystackDispute, outcome: DisputeOutcome, isNew = false): Promise<void> {
  const disputeId = dispute.id
  const reference = disputeReference(payment.reference, disputeId)
  const accepted = disputeState(dispute) === "lost"
  const weWon = disputeState(dispute) === "won"
  const documentId = payment.billing_document_id
  const { document } = outcome
  const check = outcome.unsure
    ? " Part of this payment was already refunded, and that refund may have paid for this dispute. Compare them in the Paystack dashboard."
    : ""

  if (outcome.debited) {
    await alertOpsFinance({
      title: `Chargeback opened: ${outcome.amountKes} KES on ${payment.reference} (org #${payment.org_id})`,
      body: document
        ? `Paystack dispute ${disputeId}. ${outcome.amountKes} KES was taken off what ${document.number} has received until it is resolved. ${standingText(document)} Answer the dispute in the Paystack dashboard before its due date.${check}`
        : `Paystack dispute ${disputeId}. ${outcome.amountKes} KES was taken off the org's balance until it is resolved; available is now ${outcome.availableAfter} KES.${outcome.availableAfter < 0 ? " That is below zero: the money was already held for or spent on campaigns." : ""} Answer the dispute in the Paystack dashboard before its due date.${check}`,
      email: true,
    })
  }
  if (outcome.reversed) {
    await alertOpsFinance({
      title: `Chargeback ${outcome.won ? "won" : "settled for less"}: ${outcome.amountKes} KES back on ${document ? document.number : `org #${payment.org_id}`}`,
      body: `Paystack dispute ${disputeId} on ${payment.reference} was ${outcome.won ? "resolved in our favour" : outcome.countedKes > 0 ? `paid out by a refund that had already taken ${outcome.countedKes} KES off` : "accepted for less than was taken"}, so the amount is back ${document ? `on the invoice. ${standingText(document)}` : "in the org's balance."}${outcome.wasAsked && !outcome.won ? ` ${UNDO_BY_HAND}` : ""}`,
      email: true,
    })
  }
  if (outcome.unnamed) {
    const title = `Check this chargeback: ${outcome.owedKes} KES on ${payment.reference} (org #${payment.org_id})`
    if (await firstTime(payment, `${reference}-unnamed`, title)) {
      await alertOpsFinance({
        title,
        body: `Paystack dispute ${disputeId} was lost, but Paystack names no amount. ${outcome.owedKes} KES is off ${documentId === null ? "the org's balance" : "the invoice"} for it. See in the Paystack dashboard what was paid back; if that is more, it hasn't all been taken off.`,
        email: true,
      })
    }
  }
  if (isNew && !outcome.debited && !weWon && !accepted && outcome.othersKes > 0) {
    await alertOpsFinance({
      title: `Another chargeback on ${payment.reference} (org #${payment.org_id})`,
      body: `Paystack dispute ${disputeId}. Nothing more was taken off, because an earlier dispute already holds this payment's money. Answer this one in the Paystack dashboard before its due date too.`,
      email: true,
    })
  }
}
