import { randomBytes } from "node:crypto"

import type { Payment } from "@prisma/client"

import { recordOnlineMoney, standingText } from "@/lib/billing/documents"
import { disputePrefix } from "@/lib/payments/disputes"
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
  const changed = await prisma.$transaction(async (tx) => {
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
      const taken = await tx.billingDocumentPayment.findUnique({ where: { provider_ref: refund.reference } })
      if (taken) {
        await recordOnlineMoney(tx, taken.document_id, {
          providerRef: `${refund.reference}-reversal`,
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

type PaymentForSync = Pick<Payment, "id" | "org_id" | "status" | "reference" | "channel" | "billing_document_id">

/**
 * Bring our rows for one payment in line with Paystack's refund list. A refund we already
 * know is matched by Paystack id, or by the `adm-refund-N` reference in its merchant note.
 * One we don't know was made in the Paystack dashboard: it is imported as a Refund plus a
 * `cash_refund` debit, so the advertiser can no longer spend money that went back to them.
 * A refund of an invoice payment comes off that invoice instead, which then shows as owed again.
 * Idempotent: the `ps-refund-<id>` reference is unique on both tables.
 */
export async function applyPaystackRefunds(payment: PaymentForSync, items: PaystackRefund[]): Promise<{ imported: number }> {
  let imported = 0
  // Never credited (Paystack charged the wrong amount, or it hasn't settled yet): refunding it takes nothing
  // from the balance. One that settles later is picked up by the nightly run.
  if (payment.status !== "success") {
    if (items.length) console.warn(`[refunds] ignoring Paystack refunds on ${payment.reference}: it was never credited (${payment.status})`)
    return { imported }
  }
  for (const item of items) {
    const providerId = String(item.id)
    const noteRef = item.merchant_note?.match(/^(adm-refund-\d+):/)?.[1]
    let row =
      (await prisma.refund.findFirst({ where: { provider_refund_id: providerId } })) ??
      (noteRef ? await prisma.refund.findUnique({ where: { reference: noteRef } }) : null)

    if (row && !row.provider_refund_id) {
      row = await prisma.refund.update({ where: { id: row.id }, data: { provider_refund_id: providerId } })
    }
    if (!row) {
      // A refund Paystack never sent moved no money: nothing to import.
      if (item.status === "failed") continue
      const reference = `ps-refund-${item.id}`
      const amountKes = fromSubunit(item.amount)
      const created = await prisma.$transaction(async (tx) => {
        await lockOrg(tx, payment.org_id)
        if (await tx.refund.findUnique({ where: { reference } })) return null
        // One of our own refunds on this payment has no Paystack id yet (webhook raced the save, or
        // createRefund timed out). This item may be that refund, so importing it could debit twice.
        // Leave it: the row stays in Needs attention for a human.
        const unmatched = await tx.refund.count({
          where: { payment_id: payment.id, provider_refund_id: null, status: { not: "failed" } },
        })
        if (unmatched > 0) {
          console.warn(`[refunds] not importing Paystack refund ${item.id}: ${payment.reference} has an unmatched refund of ours`)
          return null
        }
        // A chargeback on this payment already took the disputed amount off the balance, and an
        // accepted dispute is paid back to the payer as a refund. Importing it would debit twice.
        // Not one we won, though: that debit was given back.
        const startsWith = disputePrefix(payment.reference)
        const documentId = payment.billing_document_id
        const chargebacks =
          documentId === null
            ? await tx.walletTransaction.aggregate({ where: { reference: { startsWith } }, _sum: { amount_kes: true } })
            : await tx.billingDocumentPayment.aggregate({ where: { provider_ref: { startsWith } }, _sum: { amount_kes: true } })
        if (Number(chargebacks._sum.amount_kes ?? 0) < 0) {
          console.warn(`[refunds] not importing Paystack refund ${item.id}: ${payment.reference} has a chargeback already debited`)
          return null
        }
        const imported = {
          payment_id: payment.id,
          org_id: payment.org_id,
          amount_kes: amountKes,
          status: "processing",
          reference,
          provider_refund_id: providerId,
          reason: "Made in the Paystack dashboard",
          created_by_email: item.refunded_by || "paystack-dashboard",
        }
        if (documentId !== null) {
          const document = await recordOnlineMoney(tx, documentId, {
            providerRef: reference,
            amountKes: -amountKes,
            channel: payment.channel,
            reference: payment.reference,
            at: new Date(),
            note: "Refunded through Paystack",
          })
          return { refund: await tx.refund.create({ data: imported }), document, availableAfter: 0 }
        }
        const ledger = await tx.walletTransaction.create({
          data: {
            org_id: payment.org_id,
            kind: "cash_refund",
            amount_kes: -amountKes,
            provider: "paystack",
            reference,
            description: `Refund to your original payment method (${payment.reference})`,
            occurred_at: new Date(),
          },
        })
        const refund = await tx.refund.create({
          data: { ...imported, wallet_transaction_id: ledger.id },
        })
        // A dashboard refund skips refundCredit's "only what's available" check, so it can hand
        // back money already held for, or spent on, a campaign. Read it under the same lock.
        return { refund, document: null, availableAfter: await availableKes(tx, payment.org_id) }
      })
      if (!created) continue
      row = created.refund
      if (created.document) {
        await alertOpsFinance({
          title: `Refund recorded on ${created.document.number}: ${amountKes} KES`,
          body: `A refund of ${payment.reference} was made in the Paystack dashboard, so it came off the invoice. ${standingText(created.document)}${created.document.status !== "void" && created.document.balanceKes > 0 ? " Void the invoice if the customer shouldn't pay it again." : ""}`,
          email: true,
        })
      }
      if (created.availableAfter < 0) {
        await alertOpsFinance({
          title: `Paystack dashboard refund overdrew org #${payment.org_id}`,
          body: `A ${amountKes} KES refund on ${payment.reference} was made in the Paystack dashboard and left the org's available balance at ${created.availableAfter} KES. That money was already held for or spent on campaigns. Refund from Admobi Finances instead, which only refunds what's available.`,
          email: true,
        })
      }
      imported += 1
      await refundNotice(row.id, "sent")
    }

    switch (item.status) {
      case "processed": {
        const { count } = await prisma.refund.updateMany({
          where: { id: row.id, status: { in: ["pending", "processing", "needs_attention"] } },
          data: { status: "processed" },
        })
        if (count) await refundNotice(row.id, "processed")
        break
      }
      case "failed":
        if (await failRefund(row.id, "Paystack reported the refund failed")) await refundNotice(row.id, "delayed")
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
