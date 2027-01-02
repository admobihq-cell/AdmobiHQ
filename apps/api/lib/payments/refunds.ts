import { randomBytes } from "node:crypto"

import type { Payment, Prisma } from "@prisma/client"

import { documentStanding, recordOnlineMoney, standingText } from "@/lib/billing/documents"
import {
  applyDispute, archivedKey, disputePrefix, disputeResults, disputeRows, disputeState, firstTime, heldByDispute, knownResults, readDisputes, reportDispute, settleDispute,
  type DisputeOutcome, type PaystackDispute, type Snapshot,
} from "@/lib/payments/disputes"
import { availableKes, lockOrg } from "@/lib/payments/funding"
import { alertOpsFinance, notifyRefundUpdate } from "@/lib/payments/money-notify"
import { createRefund, fromSubunit, listRefunds, PaystackError, verifyTransaction, type PaystackRefund } from "@/lib/payments/paystack"
import { prisma } from "@/lib/prisma"

const roundKes = (value: number) => Math.round(value * 100) / 100

type RefundablePayment = { id: number; reference: string; amountKes: number; refundedKes: number; paidAt: Date }

/** Spread a refund over the newest payments first, never past what any one payment has left. */
export function allocateRefund(
  amountKes: number,
  payments: RefundablePayment[],
): { paymentId: number; reference: string; amountKes: number }[] {
  let remainingCents = Math.round(amountKes * 100)
  const slices: { paymentId: number; reference: string; amountKes: number }[] = []
  for (const p of [...payments].sort((a, b) => b.paidAt.getTime() - a.paidAt.getTime())) {
    if (remainingCents <= 0) break
    const leftCents = Math.round(p.amountKes * 100) - Math.round(p.refundedKes * 100)
    if (leftCents <= 0) continue
    const take = Math.min(leftCents, remainingCents)
    slices.push({ paymentId: p.id, reference: p.reference, amountKes: take / 100 })
    remainingCents -= take
  }
  if (remainingCents > 0) throw new RangeError("Not enough refundable Paystack payments for this amount")
  return slices
}

const refundMethod = (channel: string | null): "mpesa" | "card" | "other" =>
  channel === "mobile_money" ? "mpesa" : channel === "card" ? "card" : "other"

/** 4xx that prove Paystack did NOT create the refund. 408/429 and 5xx/network are "unknown". */
const isDefiniteRejection = (error: unknown) =>
  error instanceof PaystackError && [400, 401, 403, 404, 422].includes(error.status)

/**
 * A refund that will never complete: give the money back to the balance, or to the invoice it paid, once. What a lost
 * dispute is owed of it (it was its payout, or had left it short) goes to that dispute in the same step, so it is never free.
 * Null when it had already ended.
 */
async function failRefund(
  refundId: number,
  reason: string,
  { neverSent = false, sync }: { neverSent?: boolean; sync?: { payment: Payment; snapshot: Snapshot } } = {},
): Promise<{ dispute: PaystackDispute; outcome: DisputeOutcome }[] | null> {
  const { org_id } = await prisma.refund.findUniqueOrThrow({ where: { id: refundId }, select: { org_id: true } })
  return prisma.$transaction(async (tx) => {
    // A dispute reads which refunds still count under the same lock.
    await lockOrg(tx, org_id)
    const { count } = await tx.refund.updateMany({
      // If Paystack turned out to have it after all, another run has saved its id by now.
      where: { id: refundId, status: { in: ["pending", "processing", "needs_attention"] }, ...(neverSent ? { provider_refund_id: null } : {}) },
      data: { status: "failed" },
    })
    if (!count) return null
    const settleLost = async () => {
      const settled = []
      for (const dispute of sync?.snapshot.disputes.filter((d) => disputeState(d) === "lost") ?? []) {
        const outcome = await settleDispute(tx, sync!.payment, dispute, sync!.snapshot)
        if (outcome) settled.push({ dispute, outcome })
      }
      return settled
    }
    const refund = await tx.refund.findUniqueOrThrow({
      where: { id: refundId },
      include: { payment: { select: { billing_document_id: true, channel: true, reference: true } } },
    })
    if (refund.payment.billing_document_id !== null) {
      // Only what was taken off the invoice goes back on it.
      const rows = await tx.billingDocumentPayment.findMany({
        where: { OR: [{ provider_ref: refund.reference }, { provider_ref: { startsWith: `${refund.reference}-` } }] },
      })
      for (const taken of rows) {
        await recordOnlineMoney(tx, taken.document_id, {
          providerRef: `${taken.provider_ref}-reversal`,
          amountKes: -Number(taken.amount_kes),
          channel: refund.payment.channel,
          reference: refund.payment.reference,
          at: new Date(),
          note: `Refund failed: ${reason}`.slice(0, 500),
        })
      }
      return settleLost()
    }
    await tx.walletTransaction.createMany({
      data: [
        {
          org_id: refund.org_id,
          kind: "adjustment",
          amount_kes: refund.amount_kes,
          provider: "paystack",
          reference: `${refund.reference}-reversal`,
          description: `Refund ${refund.reference} failed: ${reason}`.slice(0, 500),
          occurred_at: new Date(),
        },
      ],
      skipDuplicates: true,
    })
    return settleLost()
  }, { maxWait: 10_000, timeout: 20_000 })
}

async function markNeedsAttention(refundId: number): Promise<boolean> {
  const { count } = await prisma.refund.updateMany({
    where: { id: refundId, status: { in: ["pending", "processing"] } },
    data: { status: "needs_attention" },
  })
  return count > 0
}

async function refundNotice(refundId: number, stage: "sent" | "processed" | "delayed") {
  const r = await prisma.refund.findUnique({ where: { id: refundId }, include: { payment: true } })
  if (!r) return
  await notifyRefundUpdate({
    orgId: r.org_id,
    amountKes: Number(r.amount_kes),
    method: refundMethod(r.payment.channel),
    stage,
    payerUserId: r.payment.created_by,
    document: r.payment.billing_document_id === null ? null : await documentStanding(prisma, r.payment.billing_document_id),
  })
}

/**
 * Ops refunds unused credit to the original Paystack payments (spec §5.5). The
 * `cash_refund` rows are written before calling Paystack, under the org lock,
 * so the same credit can never be refunded or spent twice.
 */
export async function refundCredit(input: {
  orgId: number
  amountKes: number
  reason: string
  opsEmail: string
}): Promise<{ refundIds: number[]; rejected: number; unconfirmed: number }> {
  const amountKes = roundKes(input.amountKes)
  if (!(amountKes > 0)) throw new RangeError("Refund amount must be positive")

  const slices = await prisma.$transaction(
    async (tx) => {
      await lockOrg(tx, input.orgId)
      if ((await availableKes(tx, input.orgId)) < amountKes) {
        throw new RangeError("Refund is larger than the available balance")
      }
      const payments = await tx.payment.findMany({
        // Not the ones that paid an invoice: that money was never in the balance.
        where: { org_id: input.orgId, status: "success", provider: "paystack", paid_at: { not: null }, billing_document_id: null },
        include: { refunds: { where: { status: { not: "failed" } }, select: { amount_kes: true } } },
      })
      // Money a chargeback took (or may take) back can't be refunded to that payer as well.
      const chargebacks = await tx.walletTransaction.findMany({
        where: { org_id: input.orgId, reference: { startsWith: "ps-dispute-" } },
        select: { reference: true, amount_kes: true },
      })
      const chargedBackKes = (paymentReference: string) =>
        -chargebacks
          .filter((row) => row.reference!.startsWith(disputePrefix(paymentReference)))
          .reduce((sum, row) => sum + Number(row.amount_kes), 0)
      const allocation = allocateRefund(
        amountKes,
        payments.map((p) => ({
          id: p.id,
          reference: p.reference,
          amountKes: Number(p.amount_kes),
          refundedKes: p.refunds.reduce((sum, r) => sum + Number(r.amount_kes), 0) + Math.max(0, chargedBackKes(p.reference)),
          paidAt: p.paid_at!,
        })),
      )

      const created: { id: number; reference: string; paymentReference: string; amountKes: number }[] = []
      for (const slice of allocation) {
        const draft = await tx.refund.create({
          data: {
            payment_id: slice.paymentId,
            org_id: input.orgId,
            amount_kes: slice.amountKes,
            reference: `adm-refund-tmp-${randomBytes(6).toString("hex")}`,
            reason: input.reason,
            created_by_email: input.opsEmail,
          },
        })
        const reference = `adm-refund-${draft.id}`
        const ledger = await tx.walletTransaction.create({
          data: {
            org_id: input.orgId,
            kind: "cash_refund",
            amount_kes: -slice.amountKes,
            provider: "paystack",
            reference,
            description: `Refund to payer (${slice.reference}): ${input.reason}`.slice(0, 500),
            occurred_at: new Date(),
          },
        })
        await tx.refund.update({ where: { id: draft.id }, data: { reference, wallet_transaction_id: ledger.id } })
        created.push({ id: draft.id, reference, paymentReference: slice.reference, amountKes: slice.amountKes })
      }
      return created
    },
    { maxWait: 10_000, timeout: 20_000 },
  )

  const rejectedOn = new Set<string>()
  for (const slice of slices) {
    try {
      const result = await createRefund({
        transactionReference: slice.paymentReference,
        amountKes: slice.amountKes,
        reference: slice.reference,
        merchantNote: input.reason,
      })
      await prisma.refund.update({ where: { id: slice.id }, data: { provider_refund_id: String(result.id) } })
      // Its webhook may have been here first, and may have said it failed.
      await prisma.refund.updateMany({
        where: { id: slice.id, status: "pending" },
        data: { status: result.status === "processed" ? "processed" : "processing" },
      })
    } catch (error) {
      console.error(`[refunds] Paystack refund ${slice.reference} failed:`, error)
      const refused = isDefiniteRejection(error)
      if (refused) rejectedOn.add(slice.paymentReference)
      const changed = refused
        ? await failRefund(slice.id, error instanceof Error ? error.message : "rejected by Paystack")
        : await markNeedsAttention(slice.id)
      if (changed) await refundNotice(slice.id, "delayed")
    }
  }

  // An open dispute could only take what those refunds left, so it may be owed more now.
  for (const reference of rejectedOn) await syncAgain(reference)

  // A8 once per request, not once per slice. Only what is still on its way: a webhook may have failed one by now.
  const rows = await prisma.refund.findMany({ where: { id: { in: slices.map((s) => s.id) } }, include: { payment: true }, orderBy: { id: "asc" } })
  const rejected = rows.filter((r) => r.status === "failed").length
  const sent = rows.filter((r) => r.status !== "failed" && r.provider_refund_id)
  if (sent[0]) {
    await notifyRefundUpdate({
      orgId: input.orgId,
      amountKes: roundKes(sent.reduce((sum, r) => sum + Number(r.amount_kes), 0)),
      method: refundMethod(sent[0].payment.channel),
      stage: "sent",
      payerUserId: sent[0].payment.created_by,
    })
  }

  return { refundIds: slices.map((s) => s.id), rejected, unconfirmed: slices.length - sent.length - rejected }
}

const onInvoice = async (payment: Payment) =>
  payment.billing_document_id === null ? null : documentStanding(prisma, payment.billing_document_id)

/** The alert that asks ops to look at a refund which may be a payout, in the audit log. */
const askedKey = (refundId: number) => `ps-refund-${refundId}-unclear`

/** For when an amount goes back by itself that ops may have given back already: nothing shows us what was done by hand. */
export const UNDO_BY_HAND = "If you already gave this back by hand, take it off again."

/** A refund and a chargeback on one payment that may be the same money. Ops hears about each once. */
async function alertCheck(
  payment: Payment,
  item: PaystackRefund,
  why: "covered" | "unclear",
  { skippedKes, availableAfter, retryOf, customerKnows }: { skippedKes: number; availableAfter: number; retryOf: number | null; customerKnows: boolean },
) {
  const document = await onInvoice(payment)
  const title = `Check this refund: ${fromSubunit(item.amount)} KES on ${document ? `${document.number}, ${payment.reference}` : payment.reference}`
  if (!(await firstTime(payment, why === "unclear" ? askedKey(item.id) : `ps-refund-${item.id}-covered`, title))) return
  const from = document ? "the invoice" : "the org's balance"
  const standing = document ? `${standingText(document)} ` : ""
  const isOff = skippedKes < fromSubunit(item.amount)
  const taken = isOff
    ? `Paystack refund ${item.id} was taken off ${from}, on top of a chargeback on the payment.${skippedKes > 0 ? ` ${skippedKes} KES of it was not, because nothing more is left of the payment.` : ""}`
    : `Nothing was taken off ${from} for Paystack refund ${item.id}, because nothing more is left of the payment. If some of it is freed, the refund comes off then.`
  const means =
    retryOf === null
      ? `It may be that chargeback's payout, and Paystack doesn't tell us yet. ${isOff ? "If it proves to be, the same amount goes back by itself. " : ""}${customerKnows ? "The customer has already heard of it." : "The customer isn't told until then."}`
      : `Part of the payout for dispute ${retryOf} failed before, so this may have been sent in its place. Paystack doesn't tell us. ${
          isOff
            ? "It goes back by itself only if it fails, Paystack links it to a dispute, or it proves to be the payout of another dispute on this payment. Don't give anything back by hand before Paystack shows it as processed, or while a dispute on this payment is open. After that, if it was the new payout, give back by hand what was taken off for it. If it still goes back by itself later, we tell you, and then you have to undo yours. "
            : ""
        }${customerKnows ? "The customer has already heard of it." : "If it was for the customer, tell them, because we haven't."}`
  const below = availableAfter < 0 ? `The org's available balance is now ${availableAfter} KES. ` : ""
  await alertOpsFinance({
    title,
    body:
      why === "covered"
        ? `Paystack refund ${item.id}: ${skippedKes} KES of it was not taken off ${from}, because a chargeback on the payment already did that. ${standing}If the refund was for something else, compare both in the Paystack dashboard.`
        : `${taken} ${means} ${standing}${below}Compare both in the Paystack dashboard.`,
    email: true,
  })
}

/** A refund ops was asked to check failed, so what it took is back. `backKes` is without what a dispute took of it at once. */
async function alertWentBack(payment: Payment, item: PaystackRefund, backKes: number) {
  const title = `Refund failed: ${backKes} KES back on ${payment.reference} (org #${payment.org_id})`
  if (!(await firstTime(payment, `ps-refund-${item.id}-went-back`, title))) return
  await alertOpsFinance({
    title,
    body: `Paystack refund ${item.id}, which we asked you to check, failed. ${backKes} KES went back ${payment.billing_document_id === null ? "to the org's balance" : "on the invoice"} by itself. ${UNDO_BY_HAND} If you told the customer about the refund, tell them that it failed.`,
    email: true,
  })
}

/**
 * A lost chargeback's payout failed, or one that may have been. Once per chargeback. It says what we do with the next
 * refund of that amount, because nobody can tell a new payout from a refund of the customer's own.
 */
async function alertPayoutFailed(payment: Payment, item: PaystackRefund, { items, disputes }: Snapshot) {
  if (disputes.length === 0) return
  const kes = fromSubunit(item.amount)
  const memory = await refundMemory(prisma, [item])
  const held = heldByDispute(await disputeRows(prisma, payment))
  for (const d of disputes) {
    const state = disputeState(d)
    const heldKes = Math.max(0, held.get(d.id) ?? 0)
    const isKnown = state === "lost" && (item.dispute === d.id || memory.paidFor(item).includes(d.id))
    // Archived before we heard the result: what it holds, if anything, doesn't cover this refund.
    const mayBe = state === "unknown" && heldKes < kes && kes <= claimKes(d, payment) && !(madeAt(item) < madeAt(d)) && !item.dispute
    if (!isKnown && !mayBe) continue
    const title = `Check this chargeback: ${isKnown ? "its payout" : "a refund that may be its payout"} failed, ${kes} KES on ${payment.reference} (org #${payment.org_id})`
    if (!(await firstTime(payment, `${disputePrefix(payment.reference)}${d.id}-payout-failed`, title))) continue
    // This says all that the alert for when Paystack archives the dispute would.
    await firstTime(payment, archivedKey(payment.reference, d.id), title)
    const from = payment.billing_document_id === null ? "the org's balance" : "the invoice"
    const wholeKes = claimKes(d, payment)
    const standingKes = items.reduce((sum, other) => sum + (other.dispute === d.id && other.status !== "failed" ? fromSubunit(other.amount) : 0), 0)
    const nextPart = `If it names the dispute, it counts as the new payout and isn't taken off again. If it doesn't, it is taken off as well, even if it is the new payout. Compare them in the Paystack dashboard. If the same money came off twice, give it back by hand, but only once Paystack shows that refund as processed and no dispute on the payment is open. If all parts fail and none went out again, a refund of the whole ${wholeKes} KES counts as the payout and isn't taken off. If that one was for the customer, take it off by hand.`
    const nextOne =
      kes >= wholeKes
        ? `The next refund of ${kes} KES on this payment counts as the new payout and isn't taken off again. If you refund the customer that amount for another reason, take it off by hand.`
        : standingKes >= wholeKes
          ? `It was only a part of the payout. Other refunds that name the dispute already come to the amount we lost, so the next refund on this payment is taken off as well. If one of them fails too, look at the next refund of its amount. ${nextPart}`
          : `It was only a part of the payout. Look at the next refund of ${kes} KES on this payment. ${nextPart}`
    await alertOpsFinance({
      title,
      body: isKnown
        ? `Paystack refund ${item.id} was to pay out dispute ${d.id}, which we lost, and it failed. ${heldKes} KES stays off ${from} for the dispute. ${
            d.refund_amount
              ? nextOne
              : `Paystack named no amount for that dispute, so the next refund of ${kes} KES on this payment may be taken off as well, even if it is the new payout. Compare them in the Paystack dashboard. If the same money came off twice, give it back by hand. If it was a refund for another reason and did not come off, take it off by hand.`
          }`
        : `Paystack refund ${item.id} failed, and Paystack archived dispute ${d.id} without telling us how it ended. If we lost the dispute, that refund was its payout and ${kes} KES is still owed, but only ${heldKes} KES is off ${from} for it. See in the Paystack dashboard how the dispute ended.`,
      email: true,
    })
  }
}

/** We had closed this refund one way and Paystack now says the other. No money is moved: a person decides. */
async function alertChanged(payment: Payment, refundId: number, item: PaystackRefund) {
  const row = await prisma.refund.findUniqueOrThrow({ where: { id: refundId }, select: { status: true, reference: true, amount_kes: true } })
  if (row.status === item.status || !["processed", "failed"].includes(row.status)) return
  const document = await onInvoice(payment)
  const title = `Refund changed after it finished: ${Number(row.amount_kes)} KES on ${document ? document.number : `org #${payment.org_id}`}`
  if (!(await firstTime(payment, `${row.reference}-now-${item.status}`, title))) return
  await alertOpsFinance({
    title,
    body: `Paystack first said refund ${item.id} of ${payment.reference} was ${row.status}, and now says ${item.status}. Nothing was changed ${document ? `on the invoice. ${standingText(document)}` : "in the org's balance."} Check the refund in the Paystack dashboard.`,
    email: true,
  })
}

const madeAt = (item: { created_at?: string; createdAt?: string }) => Date.parse(item.created_at ?? item.createdAt ?? "")
const isOurs = (item: PaystackRefund, reference?: string) => /^adm-refund-\d+:/.test(item.merchant_note ?? "") || Boolean(reference?.startsWith("adm-refund-"))

/** What a dispute is about: the amount it names, or else all of the payment. */
const claimKes = (d: PaystackDispute, payment: Payment) => Math.min(fromSubunit(d.refund_amount || d.transaction?.amount || 0) || Number(payment.amount_kes), Number(payment.amount_kes))

const seenKey = (refundId: number) => `ps-refund-${refundId}-disputes`
const quietKey = (refundId: number) => `ps-refund-${refundId}-quiet`
const toldKey = (refundId: number) => `ps-refund-${refundId}-told`

export const payoutKey = (refundId: number) => `ps-refund-${refundId}-payout`

/** What we remember of these refunds in the audit log: the chargebacks each could pay out when we first saw it, the one it did pay out, and if the customer still hasn't heard of it. */
async function refundMemory(tx: Prisma.TransactionClient, items: PaystackRefund[]) {
  const events = await tx.auditEvent.findMany({
    where: { entity_type: "refund", entity_id: { in: items.flatMap((item) => [seenKey(item.id), quietKey(item.id), toldKey(item.id), payoutKey(item.id), askedKey(item.id)]) } },
    select: { entity_id: true, metadata: true },
  })
  const keys = new Map(events.map((e) => [e.entity_id, e.metadata as { disputes?: number[]; isLarger?: true } | null]))
  return {
    seen: (item: PaystackRefund) => (keys.has(seenKey(item.id)) ? (keys.get(seenKey(item.id))?.disputes ?? []) : null),
    paidFor: (item: PaystackRefund) => keys.get(payoutKey(item.id))?.disputes ?? [],
    wasUnclear: (item: PaystackRefund) => keys.has(quietKey(item.id)) && !keys.get(quietKey(item.id))?.isLarger,
    wasAsked: (item: PaystackRefund) => keys.has(askedKey(item.id)),
    isQuiet: (item: PaystackRefund) => keys.has(quietKey(item.id)) && !keys.has(toldKey(item.id)),
  }
}

/**
 * Paystack pays a lost chargeback out as a refund. Which refund belongs to which dispute: those that name it, or else
 * one of exactly its amount that no other dispute has and that wasn't made before it. Without dates, a refund we already
 * had can only be the payout of a dispute it was first seen with. An archived dispute without a result is matched by
 * what it holds. `unclear` are refunds that may still turn out to be a payout: the dispute is open, its amount or result
 * isn't named, or a refund like it failed. But when that one was known to be the payout, the next one is the new payout.
 * A part of a payout that failed can go out again without naming the dispute, also while the dispute is open: `retries`
 * are the unclear refunds that may be one.
 * `waiting` are refunds larger than an undecided dispute: the result may be larger too, so the customer isn't told yet. The caller holds `lockOrg`, so our own side can't change meanwhile.
 */
export async function matchPayouts(tx: Prisma.TransactionClient, payment: Payment, { items, disputes }: Pick<Snapshot, "items" | "disputes">) {
  const held = heldByDispute(await disputeRows(tx, payment))
  const rows = new Map((await tx.refund.findMany({ where: { payment_id: payment.id, provider_refund_id: { not: null } } })).map((r) => [r.provider_refund_id, r]))
  const memory = await refundMemory(tx, items)
  const recordedKes = (item: PaystackRefund) => {
    const row = rows.get(String(item.id))
    return row && row.status !== "failed" ? Number(row.amount_kes) : 0
  }
  const heldKes = (d: PaystackDispute) => Math.max(0, held.get(d.id) ?? 0)
  const namedKes = (d: PaystackDispute) => claimKes(d, payment)
  const isDated = (item: PaystackRefund, d: PaystackDispute) => !Number.isNaN(madeAt(item) - madeAt(d))
  const mayPay = (item: PaystackRefund, d: PaystackDispute) =>
    !item.dispute && (isDated(item, d) ? madeAt(item) >= madeAt(d) : (memory.seen(item)?.includes(d.id) ?? !rows.has(String(item.id))))
  const theirs = items.filter((item) => !isOurs(item, rows.get(String(item.id))?.reference))
  const live = theirs.filter((item) => item.status !== "failed")

  /** Refund id → dispute id. */
  const payouts = new Map<number, number>()
  const unclear = new Set<number>()
  const paid = new Set<number>()
  /** Payouts there is no doubt about, which no refund names. */
  const sure = new Set<number>()
  for (const d of disputes) {
    const named = live.filter((item) => item.dispute === d.id)
    if (named.length === 0 || disputeState(d) === "won") continue
    paid.add(d.id)
    // Archived without a result: what it holds has to cover them, as its own rows don't change any more.
    const isCovered = disputeState(d) !== "unknown" || named.reduce((sum, item) => sum + fromSubunit(item.amount) - recordedKes(item), 0) <= heldKes(d)
    for (const item of named) {
      if (isCovered) payouts.set(item.id, d.id)
      else unclear.add(item.id)
    }
  }

  const fits = (item: PaystackRefund, d: PaystackDispute) => {
    const kes = fromSubunit(item.amount)
    // A refund imported because it might be the payout came off as well, so the two together are what it took.
    const isWhatItTook = kes === roundKes(heldKes(d) + (memory.wasUnclear(item) ? recordedKes(item) : 0))
    if (disputeState(d) === "unknown") return isWhatItTook && (heldKes(d) > 0 || memory.isQuiet(item))
    return kes === namedKes(d) || (!d.refund_amount && isWhatItTook)
  }
  /** What the refunds that we count as this dispute's payout come to. */
  const paidKes = (d: PaystackDispute) => roundKes(live.reduce((sum, item) => sum + (payouts.get(item.id) === d.id ? fromSubunit(item.amount) : 0), 0))
  /**
   * Refunds that may be a part of this dispute's payout sent again: made after a part that failed and of its amount, or
   * of all that is missing when several failed. Never more than is missing, and never another dispute's payout.
   */
  const partsAgain = (d: PaystackDispute) => {
    const state = disputeState(d)
    if (state !== "lost" && state !== "open") return []
    const missingKes = roundKes(namedKes(d) - paidKes(d))
    const failedParts = theirs.filter((item) => item.status === "failed" && (item.dispute === d.id || memory.paidFor(item).includes(d.id)) && fromSubunit(item.amount) < namedKes(d))
    return live.filter((item) => {
      if (payouts.has(item.id) || !mayPay(item, d) || memory.paidFor(item).some((id) => id !== d.id)) return false
      // Not one we had already taken for the customer's own: Paystack sends a part again only after it failed.
      if (rows.has(String(item.id)) && !memory.isQuiet(item)) return false
      // Lost without an amount, nothing says what is missing. One already in doubt stays in doubt.
      if (state === "lost" && !d.refund_amount && !memory.isQuiet(item)) return false
      // Without dates nothing shows which came first, and then there are none.
      const before = failedParts.filter((part) => madeAt(item) > madeAt(part))
      const kes = fromSubunit(item.amount)
      const failedKes = roundKes(before.reduce((sum, part) => sum + fromSubunit(part.amount), 0))
      const isAllMissing = before.length > 1 && kes < namedKes(d) && kes === (d.refund_amount ? missingKes : failedKes) && kes <= failedKes
      return kes <= missingKes && (isAllMissing || before.some((part) => part.amount === item.amount))
    })
  }
  /** Refund id → the dispute it may be a new part of the payout for. */
  const retries = new Map<number, number>()
  /** Payouts taken only for their amount, each the whole of its dispute. */
  const wholes: { payout: PaystackRefund; d: PaystackDispute }[] = []
  const isDecided = (d: PaystackDispute) => disputeState(d) === "lost" || disputeState(d) === "unknown"
  // The newest dispute first: fewer refunds are new enough for it.
  for (const d of disputes.filter((x) => isDecided(x) && !paid.has(x.id)).sort((a, b) => (madeAt(b) - madeAt(a) || b.id - a.id))) {
    const exact = live.filter((item) => !payouts.has(item.id) && !unclear.has(item.id) && mayPay(item, d) && fits(item, d))
    const isNoted = (item: PaystackRefund) => memory.paidFor(item).includes(d.id)
    const payout = exact.find(isNoted) ?? exact.find((item) => !rows.has(String(item.id))) ?? exact[0]
    if (!payout) continue
    // Lost without an amount, what it took is only a guess at what was paid out. With another refund there it may be that one.
    if (disputeState(d) === "lost" && !d.refund_amount && !isNoted(payout) && live.some((item) => item !== payout && !payouts.has(item.id) && mayPay(item, d))) continue
    paid.add(d.id)
    // If one just like it failed, that one may have been the payout and this one a refund of its own. If we know it was, a
    // refund that only comes up now replaces it.
    const isLater = isNoted(payout) || (!rows.has(String(payout.id)) && memory.seen(payout) === null)
    const oneFailed = theirs.some((item) => {
      if (item.status !== "failed") return false
      // A part that failed before the whole went out doesn't count, as that whole was in doubt only for another part beside it.
      const isPartBefore = memory.isQuiet(payout) && item.amount < payout.amount && madeAt(item) < madeAt(payout)
      if (item.dispute === d.id || isNoted(item)) return !isLater && !isPartBefore
      return mayPay(item, d) && item.amount === payout.amount
    })
    if (oneFailed) unclear.add(payout.id)
    else {
      payouts.set(payout.id, d.id)
      if (exact.length === 1) sure.add(payout.id)
      if (!isNoted(payout)) wholes.push({ payout, d })
    }
  }

  // Only now, when every dispute has the payout that fits it. All parts of one failed, and both a part and the whole went
  // out after that: either can be the new payout.
  for (const { payout, d } of wholes) {
    payouts.delete(payout.id)
    if (partsAgain(d).some((item) => item !== payout && !unclear.has(item.id))) {
      sure.delete(payout.id)
      unclear.add(payout.id)
      retries.set(payout.id, d.id)
    } else payouts.set(payout.id, d.id)
  }
  for (const d of disputes) {
    for (const item of partsAgain(d)) {
      if (unclear.has(item.id)) continue
      unclear.add(item.id)
      retries.set(item.id, d.id)
    }
  }

  const undecided = disputes.filter((d) => {
    const state = disputeState(d)
    return !paid.has(d.id) && (state === "open" || (state === "lost" && !d.refund_amount) || (state === "unknown" && heldKes(d) > 0))
  })
  const waiting = new Set<number>()
  for (const item of live) {
    if (payouts.has(item.id)) continue
    const mayBeFor = undecided.filter((d) => mayPay(item, d))
    if (mayBeFor.some((d) => fromSubunit(item.amount) <= Math.max(namedKes(d), heldKes(d)))) unclear.add(item.id)
    else if (mayBeFor.length > 0 && !unclear.has(item.id)) waiting.add(item.id)
  }
  return {
    payouts,
    unclear,
    retries,
    waiting,
    isQuiet: memory.isQuiet,
    /** Payouts of this dispute to remember, for when one fails: nothing at Paystack would say what it was. */
    toNote: (d: PaystackDispute) => live.filter((item) => sure.has(item.id) && payouts.get(item.id) === d.id && !memory.paidFor(item).includes(d.id)),
    /** What each dispute's payouts are, and how much of them we had already taken off as refunds. */
    paidOut: (d: PaystackDispute) => {
      const mine = live.filter((item) => payouts.get(item.id) === d.id)
      // One that names it and failed is still owed. Until Paystack names an amount, nothing says if another has replaced it.
      const failed = d.refund_amount ? [] : theirs.filter((item) => item.status === "failed" && item.dispute === d.id)
      return { wasAsked: mine.some((item) => recordedKes(item) > 0 && memory.wasAsked(item)), count: mine.length + failed.length, kes: roundKes([...mine, ...failed].reduce((sum, item) => sum + fromSubunit(item.amount), 0)), recordedKes: roundKes(mine.reduce((sum, item) => sum + recordedKes(item), 0)) }
    },
    /** The disputes an undated refund could pay out, to remember when it is first seen. Null when we already do. */
    toRemember: (item: PaystackRefund) =>
      memory.seen(item) || rows.has(String(item.id)) ? null : disputes.filter((d) => disputeState(d) !== "won" && !isDated(item, d) && mayPay(item, d)).map((d) => d.id),
  }
}

/** A payment settles in two to four passes. Only one that keeps changing at Paystack while we read needs more. */
const MAX_PASSES = 8

/**
 * Everything Paystack holds on one payment, brought into our ledger: its refunds that failed, its disputes, then its other refunds. Then it is all read
 * again, until a fresh answer changes nothing: a dispute that is won or a refund that fails leaves room for what was cut
 * short, and another run may have finished with a newer answer than ours.
 * Every webhook, the nightly run and every refund that fails go through here, so the order they come in doesn't matter.
 * Paystack is read outside any transaction, and everything of ours is read again under the lock before it is changed.
 * Refunds are read before disputes: a payout we see then comes with a dispute at least as new.
 */
export async function syncPaymentMoney(
  payment: Payment,
  heard: { disputeId?: number; isNew?: boolean } = {},
): Promise<{ imported: number; changed: boolean } & Pick<Snapshot, "items" | "disputes">> {
  // Never credited (Paystack charged the wrong amount, or it hasn't settled yet): there is nothing to take
  // off. One that settles later is picked up by the nightly run.
  if (payment.status !== "success") {
    console.warn(`[payments] ignoring Paystack refunds and disputes on ${payment.reference}: it was never credited (${payment.status})`)
    return { imported: 0, changed: false, items: [], disputes: [] }
  }
  const txId = payment.provider_tx_id ?? (await verifyTransaction(payment.reference)).id
  let imported = 0
  for (let pass = 0; ; pass++) {
    // Counted before we ask Paystack: if another run adds to it meanwhile, our answer may be older than what it acted on.
    const results = await disputeResults(prisma, payment)
    const items = await listRefunds({ transactionId: txId })
    const known = [...(await disputeRows(prisma, payment)).map((r) => r.disputeId), ...items.flatMap((item) => item.dispute || []), ...(heard.disputeId ? [heard.disputeId] : [])]
    const disputes = knownResults(await readDisputes(payment, txId, known), items, results)
    if (pass === MAX_PASSES) {
      console.error(`[payments] ${payment.reference} still changed after ${MAX_PASSES} passes`)
      const title = `Check this payment: ${payment.reference} keeps changing (org #${payment.org_id})`
      if (await firstTime(payment, `${payment.reference}-unsettled`, title)) {
        await alertOpsFinance({ title, body: "Its refunds and chargebacks changed each time we read them from Paystack, so what we hold may not be right. Compare it in the Paystack dashboard.", email: true })
      }
      return { imported, changed: true, items, disputes }
    }
    // Decided ones first: one that is won makes room for one that is open.
    const isOpen = (d: PaystackDispute) => Number(disputeState(d) === "open")
    disputes.sort((a, b) => isOpen(a) - isOpen(b) || a.id - b.id)

    const snapshot = { items, disputes, results }
    let moved = (await applyRefunds(payment, snapshot, "failed")).changed
    for (const dispute of disputes) {
      if (await applyDispute(payment, dispute, snapshot, pass === 0 && Boolean(heard.isNew) && dispute.id === heard.disputeId)) moved = true
    }
    const result = await applyRefunds(payment, snapshot, "others")
    imported += result.imported
    if (!moved && !result.changed) return { imported, changed: pass > 0, items, disputes }
  }
}

/** After a refund of ours failed. What failed is already given back, so if Paystack can't be read the nightly run finishes it. */
async function syncAgain(reference: string): Promise<void> {
  try {
    await syncPaymentMoney(await prisma.payment.findUniqueOrThrow({ where: { reference } }))
  } catch (error) {
    console.error(`[refunds] reading ${reference} again after a failed refund didn't work:`, error)
  }
}

/**
 * Bring our rows for one payment in line with Paystack's refund list. A refund we already
 * know is matched by Paystack id, or by the `adm-refund-N` reference in its merchant note.
 * One we don't know was made in the Paystack dashboard: it is imported as a Refund plus a
 * `cash_refund` debit, so the advertiser can no longer spend money that went back to them.
 * A refund of an invoice payment comes off that invoice instead, which then shows as owed again.
 * A refund that pays out a chargeback was taken off for the dispute. One that only may be is recorded as well, as money
 * left free can be spent and money held too long can be given back; `applyDispute` then takes it into account.
 * Never more than the payment has left; the rest follows if a dispute is won.
 */
async function applyRefunds(payment: Payment, snapshot: Snapshot, which: "failed" | "others"): Promise<{ imported: number; changed: boolean }> {
  let imported = 0
  let changed = false
  for (const item of snapshot.items.filter((i) => (i.status === "failed") === (which === "failed"))) {
    const providerId = String(item.id)
    const noteRef = item.merchant_note?.match(/^(adm-refund-\d+):/)?.[1]
    let row =
      (await prisma.refund.findFirst({ where: { provider_refund_id: providerId } })) ??
      (noteRef ? await prisma.refund.findUnique({ where: { reference: noteRef } }) : null)

    if (row && !row.provider_refund_id) {
      row = await prisma.refund.update({ where: { id: row.id }, data: { provider_refund_id: providerId } })
    }
    /** The customer hears nothing of a refund that is, or may be, a chargeback's payout. */
    let isQuiet = false
    let tellNow = false
    if (!isOurs(item, row?.reference)) {
      // A refund Paystack never sent moved no money: nothing to import.
      if (item.status === "failed") {
        if (!row) {
          await alertPayoutFailed(payment, item, snapshot)
          continue
        }
        isQuiet = (await refundMemory(prisma, [item])).isQuiet(item)
      } else {
        const outcome = await recordRefund(payment, item, snapshot)
        if (!outcome) continue
        if (outcome.addKes > 0) changed = true
        if (outcome.isUnclear) await alertCheck(payment, item, "unclear", outcome)
        else {
          if (outcome.document) {
            await alertOpsFinance({
              title: `Refund recorded on ${outcome.document.number}: ${outcome.addKes} KES`,
              body: `A refund of ${payment.reference} was made in the Paystack dashboard, so it came off the invoice. ${standingText(outcome.document)}${outcome.document.status !== "void" && outcome.document.balanceKes > 0 ? " Void the invoice if the customer shouldn't pay it again." : ""}`,
              email: true,
            })
          }
          if (outcome.availableAfter < 0) {
            await alertOpsFinance({
              title: `Paystack dashboard refund overdrew org #${payment.org_id}`,
              body: `A ${outcome.addKes} KES refund on ${payment.reference} was made in the Paystack dashboard and left the org's available balance at ${outcome.availableAfter} KES. That money was already held for or spent on campaigns. Refund from Admobi Finances instead, which only refunds what's available.`,
              email: true,
            })
          }
          if (outcome.skippedKes > 0) await alertCheck(payment, item, "covered", outcome)
        }
        if (!outcome.refund) continue
        row = outcome.refund
        if (outcome.isNew) imported += 1
        if (outcome.isPayout || outcome.isUnclear || outcome.isWaiting) isQuiet = true
        else if (outcome.wasQuiet) {
          // It was the customer's own after all. One notice, of where it stands now. None if it has failed since this answer.
          isQuiet = true
          tellNow = row.status !== "failed" && (await firstTime(payment, toldKey(item.id), `Refund ${row.reference} is not a chargeback's payout`))
        } else if (outcome.isNew) await refundNotice(row.id, "sent")
      }
    }
    if (!row) continue
    const tell = async (stage: "processed" | "delayed") => {
      if (!isQuiet) await refundNotice(row.id, stage)
    }

    switch (item.status) {
      case "processed": {
        const { count } = await prisma.refund.updateMany({
          where: { id: row.id, status: { in: ["pending", "processing", "needs_attention"] } },
          data: { status: "processed" },
        })
        if (count) await tell("processed")
        else await alertChanged(payment, row.id, item)
        break
      }
      case "failed": {
        const settled = await failRefund(row.id, "Paystack reported the refund failed", { sync: { payment, snapshot } })
        if (!settled) await alertChanged(payment, row.id, item)
        else {
          changed = true
          await tell("delayed")
          const memory = await refundMemory(prisma, [item])
          const paidFor = memory.paidFor(item)
          const backKes = settled.reduce((kes, { outcome }) => kes + (outcome.debited ? -outcome.amountKes : outcome.reversed ? outcome.amountKes : 0), Number(row.amount_kes))
          if (memory.wasAsked(item) && roundKes(backKes) > 0) await alertWentBack(payment, item, roundKes(backKes))
          for (const { dispute, outcome } of settled) {
            // What a dispute takes because its own payout failed is in the alert below.
            if (item.dispute !== dispute.id && !paidFor.includes(dispute.id)) await reportDispute(payment, dispute, outcome)
          }
        }
        if (!isOurs(item, row.reference)) await alertPayoutFailed(payment, item, snapshot)
        break
      }
      case "needs-attention":
        if (await markNeedsAttention(row.id)) await tell("delayed")
        break
      default:
        await prisma.refund.updateMany({ where: { id: row.id, status: "pending" }, data: { status: "processing" } })
    }
    if (tellNow) await refundNotice(row.id, item.status === "processed" ? "processed" : item.status === "needs-attention" ? "delayed" : "sent")
  }
  return { imported, changed }
}

/** Takes one dashboard refund off, or what is missing of it. Everything is decided under the lock. Null: leave it alone. */
function recordRefund(payment: Payment, item: PaystackRefund, snapshot: Snapshot) {
  const reference = `ps-refund-${item.id}`
  const amountKes = fromSubunit(item.amount)
  return prisma.$transaction(async (tx) => {
    await lockOrg(tx, payment.org_id)
    const have = await tx.refund.findUnique({ where: { reference } })
    const match = await matchPayouts(tx, payment, snapshot)
    const isPayout = match.payouts.has(item.id)
    const isUnclear = match.unclear.has(item.id)
    const isWaiting = match.waiting.has(item.id)
    const nothing = { refund: have, isNew: false, addKes: 0, skippedKes: 0, document: null, availableAfter: 0, isPayout, isUnclear, isWaiting, retryOf: match.retries.get(item.id) ?? null, customerKnows: have !== null && !match.isQuiet(item), wasQuiet: match.isQuiet(item) }
    // A dispute already holds it, or it failed while we waited for the lock and its money is back.
    if (isPayout || have?.status === "failed") return { ...nothing, isUnclear: false }
    // One of our own refunds on this payment has no Paystack id yet (webhook raced the save, or
    // createRefund timed out). This item may be that refund, so importing it could debit twice.
    // Leave it: the row stays in Needs attention for a human.
    const unmatched = await tx.refund.count({
      where: { payment_id: payment.id, provider_refund_id: null, status: { not: "failed" } },
    })
    if (!have && unmatched > 0) {
      console.warn(`[refunds] not importing Paystack refund ${item.id}: ${payment.reference} has an unmatched refund of ours`)
      return null
    }
    const heldKes = [...heldByDispute(await disputeRows(tx, payment)).values()].reduce((sum, kes) => sum + Math.max(0, kes), 0)
    const haveKes = Number(have?.amount_kes ?? 0)
    let recordKes = Math.max(haveKes, amountKes)
    if (heldKes > 0 || snapshot.disputes.length > 0) {
      const others = await tx.refund.aggregate({
        where: { payment_id: payment.id, status: { not: "failed" }, reference: { not: reference } },
        _sum: { amount_kes: true },
      })
      // The payer can't get back more than they paid.
      const roomKes = Number(payment.amount_kes) - Number(others._sum.amount_kes ?? 0) - heldKes
      recordKes = roundKes(Math.max(haveKes, Math.min(amountKes, roomKes), 0))
    }
    const skippedKes = roundKes(amountKes - recordKes)
    const addKes = roundKes(recordKes - haveKes)
    const remember = (key: string, summary: string, metadata?: Prisma.InputJsonObject) =>
      tx.auditEvent.create({
        data: {
          app: "api", actor_type: "system", action: "update", entity_type: "refund", entity_id: key, org_id: payment.org_id, summary,
          ...(metadata ? { metadata } : {}),
        },
      })
    const couldPay = match.toRemember(item)
    if (couldPay && (couldPay.length > 0 || addKes <= 0)) await remember(seenKey(item.id), `Refund ${reference} first seen, with ${couldPay.length} chargeback(s) it could pay out`, { disputes: couldPay })
    if (addKes <= 0) return { ...nothing, skippedKes }
    if (!have && (isUnclear || isWaiting)) {
      await remember(quietKey(item.id), `Refund ${reference} may be a chargeback's payout, so the customer isn't told yet`, isWaiting ? { isLarger: true } : undefined)
    }

    const documentId = payment.billing_document_id
    const parts = have
      ? await (documentId === null
          ? tx.walletTransaction.count({ where: { OR: [{ reference }, { reference: { startsWith: `${reference}-` } }] } })
          : tx.billingDocumentPayment.count({ where: { OR: [{ provider_ref: reference }, { provider_ref: { startsWith: `${reference}-` } }] } }))
      : 0
    const rowReference = parts ? `${reference}-${parts + 1}` : reference
    const document =
      documentId === null
        ? null
        : await recordOnlineMoney(tx, documentId, {
            providerRef: rowReference,
            amountKes: -addKes,
            channel: payment.channel,
            reference: payment.reference,
            at: new Date(),
            note: "Refunded through Paystack",
          })
    const ledger =
      documentId === null
        ? await tx.walletTransaction.create({
            data: {
              org_id: payment.org_id,
              kind: "cash_refund",
              amount_kes: -addKes,
              provider: "paystack",
              reference: rowReference,
              description: `Refund to your original payment method (${payment.reference})`,
              occurred_at: new Date(),
            },
          })
        : null
    const refund = have
      ? await tx.refund.update({ where: { id: have.id }, data: { amount_kes: recordKes } })
      : await tx.refund.create({
          data: {
            payment_id: payment.id,
            org_id: payment.org_id,
            amount_kes: recordKes,
            status: "processing",
            reference,
            provider_refund_id: String(item.id),
            reason: "Made in the Paystack dashboard",
            created_by_email: item.refunded_by || "paystack-dashboard",
            wallet_transaction_id: ledger?.id ?? null,
          },
        })
    // A dashboard refund skips refundCredit's "only what's available" check, so it can hand
    // back money already held for, or spent on, a campaign. Read it under the same lock.
    return { ...nothing, refund, isNew: !have, addKes, skippedKes, document, availableAfter: ledger ? await availableKes(tx, payment.org_id) : 0 }
  })
}

/**
 * refund.* webhooks. The payload carries only the transaction reference, amount and status
 * (no refund id, no merchant note), so it is a trigger for `syncPaymentMoney`. Each notice fires only when our row's status actually changed.
 */
export async function handleRefundEvent(event: string, data: { transaction_reference?: string }): Promise<void> {
  const payment = data.transaction_reference
    ? await prisma.payment.findUnique({ where: { reference: data.transaction_reference } })
    : null
  if (!payment) {
    console.warn(`[refunds] ${event} for a payment we don't have (${data.transaction_reference ?? "no reference"})`)
    return
  }
  await syncPaymentMoney(payment)
}

/**
 * Nightly: every payment with a Paystack refund in the last `days` days, so a missed webhook still lands.
 * ponytail: two to four reads from Paystack per payment, one after another. If refunds pass a few hundred a month, skip
 * payments whose refunds are all recorded and final.
 */
export async function reconcileRefunds(days = 30): Promise<{ imported: number }> {
  const items = await listRefunds({ from: new Date(Date.now() - days * 86_400_000).toISOString() })
  const payments = await prisma.payment.findMany({
    where: { provider_tx_id: { in: [...new Set(items.map((r) => String(r.transaction)))].map((id) => BigInt(id)) } },
  })
  let imported = 0
  for (const p of payments) {
    try {
      imported += (await syncPaymentMoney(p)).imported
    } catch (error) {
      console.error(`[refunds] reconcile ${p.reference} failed:`, error)
    }
  }
  return { imported }
}

/**
 * Nightly, after `reconcileRefunds`: refunds of ours that never got a Paystack id, because the request
 * stopped between the debit and the call to Paystack, or the call got no answer. An hour later
 * Paystack's own list settles it. If every refund it has on that payment is accounted for, ours was
 * never made and the money goes back to the balance; otherwise it stays with a human.
 */
export async function reconcileUnsentRefunds(olderThanMinutes = 60): Promise<{ released: number }> {
  const stuck = await prisma.refund.findMany({
    where: {
      provider_refund_id: null,
      status: { in: ["pending", "needs_attention"] },
      created_at: { lt: new Date(Date.now() - olderThanMinutes * 60_000) },
    },
    include: { payment: true },
    take: 200,
  })
  let released = 0
  for (const refund of stuck) {
    try {
      const { payment } = refund
      const { items, disputes } = await syncPaymentMoney(payment)
      const known = new Set(
        (
          await prisma.refund.findMany({
            where: { payment_id: payment.id, provider_refund_id: { not: null } },
            select: { provider_refund_id: true },
          })
        ).map((r) => r.provider_refund_id),
      )
      // A chargeback's payout has no refund of its own here: the dispute holds it.
      const { payouts } = await prisma.$transaction(async (tx) => {
        await lockOrg(tx, payment.org_id)
        return matchPayouts(tx, payment, { items, disputes })
      })
      const now = await prisma.refund.findUniqueOrThrow({ where: { id: refund.id } })
      if (now.provider_refund_id) continue
      if (items.every((item) => item.status === "failed" || known.has(String(item.id)) || payouts.has(item.id))) {
        if (!(await failRefund(refund.id, "it never reached Paystack", { neverSent: true }))) continue
        released += 1
        await syncAgain(payment.reference)
        await alertOpsFinance({
          title: `Refund not sent: ${Number(refund.amount_kes)} KES back on org #${refund.org_id}`,
          body: `${refund.reference} never reached Paystack, so nothing was paid out and the amount is back in the org's balance. Send the refund again from Finances.`,
          email: true,
        })
      } else {
        await markNeedsAttention(refund.id)
        const title = `Check this refund: ${Number(refund.amount_kes)} KES on ${payment.reference} was never confirmed (org #${refund.org_id})`
        if (await firstTime(payment, `${refund.reference}-unsent`, title)) {
          await alertOpsFinance({
            title,
            body: `Paystack never confirmed ${refund.reference}, and it has a refund on this payment that we can't place, which may be this one. The amount stays off the org's balance until that is clear. Compare both in the Paystack dashboard.`,
            email: true,
          })
        }
      }
    } catch (error) {
      console.error(`[refunds] checking unsent ${refund.reference} failed:`, error)
    }
  }
  return { released }
}
