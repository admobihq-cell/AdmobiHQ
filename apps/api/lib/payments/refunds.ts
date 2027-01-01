import { randomBytes } from "node:crypto"

import type { Payment } from "@prisma/client"

import { documentStanding, recordOnlineMoney, standingText } from "@/lib/billing/documents"
import { applyDispute, disputePrefix, disputeRows, disputeState, firstTime, heldByDispute, readDisputes, type PaystackDispute } from "@/lib/payments/disputes"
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

/** A refund that will never complete: give the money back to the balance, or to the invoice it paid, once. */
async function failRefund(refundId: number, reason: string): Promise<boolean> {
  const { org_id } = await prisma.refund.findUniqueOrThrow({ where: { id: refundId }, select: { org_id: true } })
  const changed = await prisma.$transaction(async (tx) => {
    // A dispute reads which refunds still count under the same lock.
    await lockOrg(tx, org_id)
    const { count } = await tx.refund.updateMany({
      where: { id: refundId, status: { in: ["pending", "processing", "needs_attention"] } },
      data: { status: "failed" },
    })
    if (!count) return false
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
      return true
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
    return true
  })
  return changed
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

  let sent = 0
  let rejected = 0
  const rejectedOn = new Set<string>()
  for (const slice of slices) {
    try {
      const result = await createRefund({
        transactionReference: slice.paymentReference,
        amountKes: slice.amountKes,
        reference: slice.reference,
        merchantNote: input.reason,
      })
      await prisma.refund.update({
        where: { id: slice.id },
        data: {
          provider_refund_id: String(result.id),
          status: result.status === "processed" ? "processed" : "processing",
        },
      })
      sent += 1
    } catch (error) {
      console.error(`[refunds] Paystack refund ${slice.reference} failed:`, error)
      const refused = isDefiniteRejection(error)
      if (refused) {
        rejected += 1
        rejectedOn.add(slice.paymentReference)
      }
      const changed = refused
        ? await failRefund(slice.id, error instanceof Error ? error.message : "rejected by Paystack")
        : await markNeedsAttention(slice.id)
      if (changed) await refundNotice(slice.id, "delayed")
    }
  }

  // An open dispute could only take what those refunds left, so it may be owed more now.
  for (const reference of rejectedOn) await syncAgain(reference)

  // A8 once per request, not once per slice.
  if (sent > 0) {
    const first = await prisma.refund.findUniqueOrThrow({ where: { id: slices[0]!.id }, include: { payment: true } })
    await notifyRefundUpdate({
      orgId: input.orgId,
      amountKes,
      method: refundMethod(first.payment.channel),
      stage: "sent",
      payerUserId: first.payment.created_by,
    })
  }

  return { refundIds: slices.map((s) => s.id), rejected, unconfirmed: slices.length - sent - rejected }
}

const onInvoice = async (payment: Payment) =>
  payment.billing_document_id === null ? null : documentStanding(prisma, payment.billing_document_id)

/** Refunds that weren't taken off, or only in part, because of a chargeback on the payment. Ops hears about each once. */
async function alertNotTaken(payment: Payment, item: PaystackRefund, skippedKes: number, why: "covered" | "unclear") {
  const document = await onInvoice(payment)
  const title = `Check this refund: ${fromSubunit(item.amount)} KES on ${document ? `${document.number}, ${payment.reference}` : payment.reference}`
  if (!(await firstTime(payment, `ps-refund-${item.id}-${why}`, title))) return
  const from = document ? "the invoice" : "the org's balance"
  await alertOpsFinance({
    title,
    body:
      why === "covered"
        ? `Paystack refund ${item.id}: ${skippedKes} KES of it was not taken off ${from}, because a chargeback on the payment already did that. ${document ? `${standingText(document)} ` : ""}If the refund was for something else, compare both in the Paystack dashboard.`
        : `Paystack refund ${item.id} was not taken off ${from}. It may be the payout of a chargeback on the payment whose result or amount Paystack hasn't given yet, and that money is already off. ${document ? `${standingText(document)} ` : ""}Once Paystack shows the result, this is worked out again. Compare both in the Paystack dashboard.`,
    email: true,
  })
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
/** Both dated, and the refund came first: it can't be what paid the dispute out. */
const madeBefore = (item: PaystackRefund, dispute: PaystackDispute) => madeAt(item) < madeAt(dispute)
const isOurs = (item: PaystackRefund, reference?: string) => /^adm-refund-\d+:/.test(item.merchant_note ?? "") || Boolean(reference?.startsWith("adm-refund-"))

/**
 * Paystack pays a lost chargeback out as a refund. Which refund belongs to which dispute: the one that names it, or else
 * one of exactly its amount that no other dispute has and that wasn't made before it. `unclear` are refunds we don't
 * have that may still turn out to be a payout: the dispute is open, or was lost without an amount.
 */
async function matchPayouts(payment: Payment, disputes: PaystackDispute[], items: PaystackRefund[]) {
  const rows = await disputeRows(prisma, payment)
  const held = heldByDispute(rows)
  const have = new Map(
    (await prisma.refund.findMany({ where: { payment_id: payment.id, provider_refund_id: { not: null } }, select: { provider_refund_id: true, reference: true } })).map((r) => [r.provider_refund_id, r.reference]),
  )
  const candidates = items.filter((item) => item.status !== "failed" && !isOurs(item, have.get(String(item.id))))
  /** Refund id → dispute id. */
  const payouts = new Map<number, number>()
  for (const item of candidates) {
    const dispute = disputes.find((d) => d.id === item.dispute)
    if (dispute && disputeState(dispute) !== "won") payouts.set(item.id, dispute.id)
  }
  const unpaid = disputes.filter((d) => ![...payouts.values()].includes(d.id))
  const namedKes = (d: PaystackDispute) => Math.min(fromSubunit(d.refund_amount || d.transaction?.amount || 0) || Number(payment.amount_kes), Number(payment.amount_kes))
  const mayPay = (item: PaystackRefund, d: PaystackDispute) => !payouts.has(item.id) && !item.dispute && !madeBefore(item, d)

  // The newest dispute first: fewer refunds are new enough for it.
  for (const d of unpaid.filter((x) => disputeState(x) === "lost").sort((a, b) => (madeAt(b) - madeAt(a) || b.id - a.id))) {
    const dated = (item: PaystackRefund) => !Number.isNaN(madeAt(item)) && !Number.isNaN(madeAt(d))
    const exact = candidates.filter((item) => {
      const kes = fromSubunit(item.amount)
      // One we took off before this dispute is a refund of its own, unless the dates say otherwise.
      const known = have.has(String(item.id)) && rows.some((r) => r.disputeId === d.id) && !dated(item)
      return mayPay(item, d) && !known && (kes === namedKes(d) || kes === held.get(d.id))
    })
    const payout = exact.find((item) => !have.has(String(item.id))) ?? exact[0]
    if (payout) payouts.set(payout.id, d.id)
  }

  const paid = new Set(payouts.values())
  const undecided = unpaid.filter((d) => disputeState(d) === "open" || (disputeState(d) === "lost" && !d.refund_amount && !paid.has(d.id)))
  const unclear = new Set(
    candidates
      .filter((item) => !have.has(String(item.id)) && undecided.some((d) => mayPay(item, d) && fromSubunit(item.amount) <= Math.max(namedKes(d), held.get(d.id) ?? 0)))
      .map((item) => item.id),
  )
  return { payouts, unclear }
}

/** Each pass can only free or use room that a refund or dispute before it left, so it settles in a few. */
const MAX_PASSES = 6

/**
 * Everything Paystack holds on one payment, brought into our ledger: its disputes, then its refunds, and again until
 * nothing changes, because a dispute that is won or a refund that fails leaves room for what was cut short or left out.
 * Every webhook, the nightly run and every refund that fails go through here, so the order they come in doesn't matter.
 * Paystack is read first and outside any transaction. Refunds are read before disputes: a payout we see then
 * comes with a dispute at least as new.
 */
export async function syncPaymentMoney(
  payment: Payment,
  heard: { dispute?: PaystackDispute; isNew?: boolean } = {},
): Promise<{ imported: number; changed: boolean; items: PaystackRefund[] }> {
  // Never credited (Paystack charged the wrong amount, or it hasn't settled yet): there is nothing to take
  // off. One that settles later is picked up by the nightly run.
  if (payment.status !== "success") {
    console.warn(`[payments] ignoring Paystack refunds and disputes on ${payment.reference}: it was never credited (${payment.status})`)
    return { imported: 0, changed: false, items: [] }
  }
  const txId = payment.provider_tx_id ?? heard.dispute?.transaction?.id ?? (await verifyTransaction(payment.reference)).id
  const items = await listRefunds({ transactionId: txId })
  const known = [...(await disputeRows(prisma, payment)).map((r) => r.disputeId), ...items.flatMap((item) => item.dispute || [])]
  const disputes = await readDisputes(payment, txId, heard.dispute, known)
  // Decided ones first: one that is won makes room for one that is open.
  const isOpen = (d: PaystackDispute) => Number(disputeState(d) === "open")
  disputes.sort((a, b) => isOpen(a) - isOpen(b) || a.id - b.id)

  let imported = 0
  let changed = false
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let moved = false
    if (disputes.length) {
      const { payouts } = await matchPayouts(payment, disputes, items)
      for (const dispute of disputes) {
        const payout = items.find((item) => payouts.get(item.id) === dispute.id)
        if (await applyDispute(payment, dispute, payout, pass === 0 && Boolean(heard.isNew) && dispute.id === heard.dispute?.id)) moved = true
      }
    }
    const result = await applyRefunds(payment, items, disputes)
    imported += result.imported
    moved ||= result.changed
    if (!moved) break
    changed = true
  }
  return { imported, changed, items }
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
 * A refund that pays out a chargeback was taken off for the dispute. Only what no dispute holds is
 * recorded, and the rest follows if a dispute is won. Idempotent: the `ps-refund-<id>` reference is unique on both tables.
 */
async function applyRefunds(payment: Payment, items: PaystackRefund[], disputes: PaystackDispute[]): Promise<{ imported: number; changed: boolean }> {
  let imported = 0
  let changed = false
  const { payouts, unclear } = await matchPayouts(payment, disputes, items)
  // Failed ones first: they leave room for the others.
  for (const item of [...items].sort((a, b) => Number(b.status === "failed") - Number(a.status === "failed"))) {
    const providerId = String(item.id)
    const noteRef = item.merchant_note?.match(/^(adm-refund-\d+):/)?.[1]
    let row =
      (await prisma.refund.findFirst({ where: { provider_refund_id: providerId } })) ??
      (noteRef ? await prisma.refund.findUnique({ where: { reference: noteRef } }) : null)

    if (row && !row.provider_refund_id) {
      row = await prisma.refund.update({ where: { id: row.id }, data: { provider_refund_id: providerId } })
    }
    // A refund Paystack never sent moved no money: nothing to import.
    if (!row && item.status === "failed") continue
    // Already off for the dispute it pays out.
    if (!row && payouts.has(item.id)) continue
    const reference = `ps-refund-${item.id}`
    const amountKes = fromSubunit(item.amount)
    // One from the dashboard that we don't have, or have only in part because a dispute held the rest.
    if (!row || (!payouts.has(item.id) && row.reference === reference && row.status !== "failed" && item.status !== "failed" && Number(row.amount_kes) < amountKes)) {
      const outcome = await prisma.$transaction(async (tx) => {
        await lockOrg(tx, payment.org_id)
        const have = await tx.refund.findUnique({ where: { reference } })
        if (!have && row) return null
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
        if (!row && unclear.has(item.id)) return { refund: null, isNew: false, addKes: 0, skippedKes: amountKes, document: null, availableAfter: 0 }
        const heldKes = [...heldByDispute(await disputeRows(tx, payment)).values()].reduce((sum, kes) => sum + Math.max(0, kes), 0)
        const haveKes = Number(have?.amount_kes ?? 0)
        let recordKes = amountKes
        if (heldKes > 0) {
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
        if (addKes <= 0) return { refund: have, isNew: false, addKes: 0, skippedKes, document: null, availableAfter: 0 }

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
                provider_refund_id: providerId,
                reason: "Made in the Paystack dashboard",
                created_by_email: item.refunded_by || "paystack-dashboard",
                wallet_transaction_id: ledger?.id ?? null,
              },
            })
        // A dashboard refund skips refundCredit's "only what's available" check, so it can hand
        // back money already held for, or spent on, a campaign. Read it under the same lock.
        return { refund, isNew: !have, addKes, skippedKes, document, availableAfter: ledger ? await availableKes(tx, payment.org_id) : 0 }
      })
      if (!outcome) continue
      if (outcome.addKes > 0) changed = true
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
      if (outcome.skippedKes > 0) await alertNotTaken(payment, item, outcome.skippedKes, !row && unclear.has(item.id) ? "unclear" : "covered")
      if (!outcome.refund) continue
      row = outcome.refund
      if (outcome.isNew) {
        imported += 1
        await refundNotice(row.id, "sent")
      }
    }

    switch (item.status) {
      case "processed": {
        const { count } = await prisma.refund.updateMany({
          where: { id: row.id, status: { in: ["pending", "processing", "needs_attention"] } },
          data: { status: "processed" },
        })
        if (count) await refundNotice(row.id, "processed")
        else await alertChanged(payment, row.id, item)
        break
      }
      case "failed":
        if (await failRefund(row.id, "Paystack reported the refund failed")) {
          changed = true
          await refundNotice(row.id, "delayed")
        } else await alertChanged(payment, row.id, item)
        break
      case "needs-attention":
        if (await markNeedsAttention(row.id)) await refundNotice(row.id, "delayed")
        break
      default:
        await prisma.refund.updateMany({ where: { id: row.id, status: "pending" }, data: { status: "processing" } })
    }
  }
  return { imported, changed }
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
 * ponytail: two reads from Paystack per payment, one after another. If refunds pass a few hundred a month, skip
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
      const { items } = await syncPaymentMoney(payment)
      const known = new Set(
        (
          await prisma.refund.findMany({
            where: { payment_id: payment.id, provider_refund_id: { not: null } },
            select: { provider_refund_id: true },
          })
        ).map((r) => r.provider_refund_id),
      )
      const now = await prisma.refund.findUniqueOrThrow({ where: { id: refund.id } })
      if (now.provider_refund_id) continue
      if (items.every((item) => item.status === "failed" || known.has(String(item.id)))) {
        if (!(await failRefund(refund.id, "it never reached Paystack"))) continue
        released += 1
        await syncAgain(payment.reference)
        await alertOpsFinance({
          title: `Refund not sent: ${Number(refund.amount_kes)} KES back on org #${refund.org_id}`,
          body: `${refund.reference} never reached Paystack, so nothing was paid out and the amount is back in the org's balance. Send the refund again from Finances.`,
          email: true,
        })
      } else {
        await markNeedsAttention(refund.id)
      }
    } catch (error) {
      console.error(`[refunds] checking unsent ${refund.reference} failed:`, error)
    }
  }
  return { released }
}
