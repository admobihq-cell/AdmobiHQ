import { randomBytes } from "node:crypto"

import type { Payment } from "@prisma/client"

import { documentStanding, recordOnlineMoney, standingText } from "@/lib/billing/documents"
import { disputePrefix, disputeRows, heldByDispute } from "@/lib/payments/disputes"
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
      if (refused) rejected += 1
      const changed = refused
        ? await failRefund(slice.id, error instanceof Error ? error.message : "rejected by Paystack")
        : await markNeedsAttention(slice.id)
      if (changed) await refundNotice(slice.id, "delayed")
    }
  }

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

type PaymentForSync = Pick<Payment, "id" | "org_id" | "status" | "reference" | "channel" | "billing_document_id" | "amount_kes">

/** True the first time only. Paystack repeats itself and the nightly run reads 30 days, so the audit log remembers. */
async function firstTime(payment: PaymentForSync, key: string, summary: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await lockOrg(tx, payment.org_id)
    if (await tx.auditEvent.findFirst({ where: { entity_type: "refund", entity_id: key }, select: { id: true } })) return false
    await tx.auditEvent.create({
      data: { app: "api", actor_type: "system", action: "update", entity_type: "refund", entity_id: key, org_id: payment.org_id, summary },
    })
    return true
  })
}

const onInvoice = async (payment: PaymentForSync) =>
  payment.billing_document_id === null ? null : documentStanding(prisma, payment.billing_document_id)

/** A chargeback already took some or all of this refund's money off, so that part wasn't recorded again. */
async function alertCovered(payment: PaymentForSync, item: PaystackRefund, skippedKes: number) {
  const document = await onInvoice(payment)
  const title = `Check this refund: ${fromSubunit(item.amount)} KES on ${document ? `${document.number}, ${payment.reference}` : payment.reference}`
  if (!(await firstTime(payment, `ps-refund-${item.id}-covered`, title))) return
  await alertOpsFinance({
    title,
    body: `Paystack refund ${item.id}: ${skippedKes} KES of it was not taken off ${document ? "the invoice" : "the org's balance"}, because a chargeback on the payment already did that. ${document ? `${standingText(document)} ` : ""}If the refund was for something else, compare both in the Paystack dashboard.`,
    email: true,
  })
}

/** We had closed this refund one way and Paystack now says the other. No money is moved: a person decides. */
async function alertChanged(payment: PaymentForSync, refundId: number, item: PaystackRefund) {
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

/**
 * Bring our rows for one payment in line with Paystack's refund list. A refund we already
 * know is matched by Paystack id, or by the `adm-refund-N` reference in its merchant note.
 * One we don't know was made in the Paystack dashboard: it is imported as a Refund plus a
 * `cash_refund` debit, so the advertiser can no longer spend money that went back to them.
 * A refund of an invoice payment comes off that invoice instead, which then shows as owed again.
 * A refund that pays out a chargeback was taken off when the dispute opened. Only what no dispute holds is
 * recorded, and the rest follows if a dispute is won. Idempotent: the `ps-refund-<id>` reference is unique on both tables.
 */
export async function applyPaystackRefunds(payment: PaymentForSync, items: PaystackRefund[]): Promise<{ imported: number }> {
  let imported = 0
  // Never credited (Paystack charged the wrong amount, or it hasn't settled yet): refunding it takes nothing
  // from the balance. One that settles later is picked up by the nightly run.
  if (payment.status !== "success") {
    if (items.length) console.warn(`[refunds] ignoring Paystack refunds on ${payment.reference}: it was never credited (${payment.status})`)
    return { imported }
  }
  /** Disputes that one of these refunds already pays out: each has only one. */
  const paidOut = new Set<number>()
  for (const item of items) {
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
    const reference = `ps-refund-${item.id}`
    const amountKes = fromSubunit(item.amount)
    // One from the dashboard that we don't have, or have only in part because a dispute held the rest.
    if (!row || (row.reference === reference && row.status !== "failed" && item.status !== "failed" && Number(row.amount_kes) < amountKes)) {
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
        const held = heldByDispute(await disputeRows(tx, payment))
        const heldKes = [...held.values()].reduce((sum, kes) => sum + Math.max(0, kes), 0)
        const haveKes = Number(have?.amount_kes ?? 0)
        let recordKes = amountKes
        if (heldKes > 0) {
          const dispute = have ? undefined : [...held].find(([id, kes]) => kes === amountKes && !paidOut.has(id))
          if (dispute) {
            paidOut.add(dispute[0])
            recordKes = 0
          } else {
            const others = await tx.refund.aggregate({
              where: { payment_id: payment.id, status: { not: "failed" }, reference: { not: reference } },
              _sum: { amount_kes: true },
            })
            // The payer can't get back more than they paid.
            const roomKes = Number(payment.amount_kes) - Number(others._sum.amount_kes ?? 0) - heldKes
            recordKes = roundKes(Math.max(haveKes, Math.min(amountKes, roomKes), 0))
          }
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
      if (outcome.skippedKes > 0) await alertCovered(payment, item, outcome.skippedKes)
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
        if (await failRefund(row.id, "Paystack reported the refund failed")) await refundNotice(row.id, "delayed")
        else await alertChanged(payment, row.id, item)
        break
      case "needs-attention":
        if (await markNeedsAttention(row.id)) await refundNotice(row.id, "delayed")
        break
      default:
        await prisma.refund.updateMany({ where: { id: row.id, status: "pending" }, data: { status: "processing" } })
    }
  }
  return { imported }
}

/**
 * refund.* webhooks. The payload carries only the transaction reference, amount and status
 * (no refund id, no merchant note), so it is a trigger: re-read that payment's refunds from
 * Paystack and apply them. Each notice fires only when our row's status actually changed.
 */
export async function handleRefundEvent(event: string, data: { transaction_reference?: string }): Promise<void> {
  const payment = data.transaction_reference
    ? await prisma.payment.findUnique({ where: { reference: data.transaction_reference } })
    : null
  if (!payment) {
    console.warn(`[refunds] ${event} for a payment we don't have (${data.transaction_reference ?? "no reference"})`)
    return
  }
  const txId = payment.provider_tx_id ?? BigInt((await verifyTransaction(payment.reference)).id)
  await applyPaystackRefunds(payment, await listRefunds({ transactionId: txId }))
}

/** Nightly: every Paystack refund of the last `days` days, so a missed webhook still lands. */
export async function reconcileRefunds(days = 30): Promise<{ imported: number }> {
  const items = await listRefunds({ from: new Date(Date.now() - days * 86_400_000).toISOString() })
  const byTx = new Map<string, PaystackRefund[]>()
  for (const r of items) byTx.set(String(r.transaction), [...(byTx.get(String(r.transaction)) ?? []), r])
  const payments = await prisma.payment.findMany({
    where: { provider_tx_id: { in: [...byTx.keys()].map((id) => BigInt(id)) } },
  })
  let imported = 0
  for (const p of payments) {
    try {
      imported += (await applyPaystackRefunds(p, byTx.get(String(p.provider_tx_id)) ?? [])).imported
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
      const txId = payment.provider_tx_id ?? BigInt((await verifyTransaction(payment.reference)).id)
      const items = await listRefunds({ transactionId: txId })
      await applyPaystackRefunds(payment, items)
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
