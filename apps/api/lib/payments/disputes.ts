import type { Payment, Prisma } from "@prisma/client"

import { recordOnlineMoney, standingText, type DocumentStanding } from "@/lib/billing/documents"
import { availableKes, lockOrg } from "@/lib/payments/funding"
import { alertOpsFinance } from "@/lib/payments/money-notify"
import { fromSubunit, paystackGet, paystackPage } from "@/lib/payments/paystack"
import { prisma } from "@/lib/prisma"

type PaystackDispute = {
  id: number
  status?: string
  resolution?: string | null
  refund_amount?: number | null
  transaction?: { reference?: string; amount?: number }
}

/** Ledger references for one dispute. The payment reference is in it so refund import can find it. */
export const disputePrefix = (paymentReference: string) => `ps-dispute-${paymentReference}-`
const disputeReference = (paymentReference: string, disputeId: number) => `${disputePrefix(paymentReference)}${disputeId}`

const roundKes = (value: number) => Math.round(value * 100) / 100

/** Every ledger row that disputes wrote for one payment: on its invoice, or else in the wallet. */
export async function disputeRows(
  tx: Prisma.TransactionClient,
  payment: Pick<Payment, "reference" | "billing_document_id">,
): Promise<{ disputeId: number; reference: string; amountKes: number }[]> {
  const startsWith = disputePrefix(payment.reference)
  const rows =
    payment.billing_document_id === null
      ? (await tx.walletTransaction.findMany({ where: { reference: { startsWith } }, select: { reference: true, amount_kes: true } })).map((r) => ({ key: r.reference!, amount: r.amount_kes }))
      : (await tx.billingDocumentPayment.findMany({ where: { provider_ref: { startsWith } }, select: { provider_ref: true, amount_kes: true } })).map((r) => ({ key: r.provider_ref!, amount: r.amount_kes }))
  return rows.map((r) => ({ disputeId: Number.parseInt(r.key.slice(startsWith.length), 10), reference: r.key, amountKes: Number(r.amount) }))
}

/** What each dispute has taken off for the payment and not given back. */
export function heldByDispute(rows: { disputeId: number; amountKes: number }[]): Map<number, number> {
  const held = new Map<number, number>()
  for (const row of rows) held.set(row.disputeId, roundKes((held.get(row.disputeId) ?? 0) - row.amountKes))
  return held
}

/**
 * charge.dispute.* webhooks: a payer asked their bank for the money back (a chargeback).
 * The event is only a trigger: the dispute is re-read from Paystack.
 *
 * The disputed amount comes off the org's balance as soon as the dispute opens, so the
 * advertiser can't spend or refund money the bank may take back. It goes back on only if
 * Paystack resolves the dispute in our favour (`declined`); any other outcome keeps it off. A dispute
 * accepted for less than was taken gives the difference back, and one the bank reopens is taken again.
 * A dispute on a payment for an invoice works the same way on that invoice, and never touches the balance.
 * What is off for a dispute never passes the payment minus its live refunds and what other disputes hold, and that is
 * worked out again on every event and every night.
 * Idempotent: each run writes only what is missing between the ledger and what the dispute says now.
 */
export async function handleDisputeEvent(event: string, data: Record<string, unknown>): Promise<void> {
  const disputeId = Number(data.id)
  if (!Number.isSafeInteger(disputeId) || disputeId <= 0) {
    console.warn(`[disputes] ${event} without a dispute id`)
    return
  }
  await applyDispute(await paystackGet<PaystackDispute>(`/dispute/${disputeId}`), event === "charge.dispute.create")
}

/**
 * Nightly: every Paystack dispute of the last `days` days, so a webhook that never arrived
 * (Paystack stops retrying after 72 h) still debits or credits. Returns how many changed the ledger.
 * ponytail: first 100 only; page through `meta` if disputes ever run past that in a month.
 */
export async function reconcileDisputes(days = 30): Promise<{ applied: number }> {
  const from = new Date(Date.now() - days * 86_400_000).toISOString()
  const { data } = await paystackPage<PaystackDispute>(`/dispute?from=${encodeURIComponent(from)}&perPage=100`)
  let applied = 0
  for (const dispute of data) {
    try {
      if (await applyDispute(dispute)) applied += 1
    } catch (error) {
      console.error(`[disputes] reconcile dispute ${dispute.id} failed:`, error)
    }
  }
  return { applied }
}

/** Brings the ledger in line with what the dispute says now. True when it wrote a ledger row. */
async function applyDispute(dispute: PaystackDispute, isNew = false): Promise<boolean> {
  const disputeId = dispute.id
  const paymentReference = dispute.transaction?.reference
  const payment = paymentReference ? await prisma.payment.findUnique({ where: { reference: paymentReference } }) : null
  if (!payment) {
    console.warn(`[disputes] dispute ${disputeId} is for a payment we don't have (${paymentReference ?? "no reference"})`)
    return false
  }
  // Its money was never credited, so there is nothing to take off the balance.
  if (payment.status !== "success") {
    console.warn(`[disputes] dispute ${disputeId} is on ${payment.reference}, which was never credited (${payment.status})`)
    return false
  }

  // A partial dispute names its amount; otherwise the whole payment is at stake. Never more than was paid.
  const disputedKes = Math.min(
    fromSubunit(dispute.refund_amount || dispute.transaction?.amount || 0) || Number(payment.amount_kes),
    Number(payment.amount_kes),
  )
  const reference = disputeReference(payment.reference, disputeId)
  const accepted = dispute.status === "resolved" && dispute.resolution !== "declined"
  const weWon = dispute.status === "resolved" && dispute.resolution === "declined"

  const documentId = payment.billing_document_id
  const outcome = await prisma.$transaction(async (tx) => {
    await lockOrg(tx, payment.org_id)
    const all = await disputeRows(tx, payment)
    const rows = all.filter((row) => row.disputeId === disputeId)
    const existing = rows.find((row) => row.reference === reference)
    const takenKes = heldByDispute(rows).get(disputeId) ?? 0
    const othersKes = [...heldByDispute(all)].reduce((total, [id, kes]) => (id === disputeId ? total : total + Math.max(0, kes)), 0)
    const refunds = (
      await tx.refund.findMany({ where: { payment_id: payment.id, status: { not: "failed" } }, select: { amount_kes: true, reference: true } })
    ).map((r) => ({ kes: Number(r.amount_kes), imported: r.reference.startsWith("ps-refund-") }))
    // An accepted chargeback is paid back as a Paystack refund. One of the same amount imported before we first heard
    // of the dispute is that money. With any other amount nobody can tell, so all of it comes off and ops checks.
    const unseen = accepted && rows.length === 0
    const paidOut = unseen && refunds.some((r) => r.imported && roundKes(r.kes) === disputedKes)
    const unsure = unseen && !paidOut && refunds.some((r) => r.imported)
    // When Paystack names no amount, a dispute we know keeps the one it opened with. While it is open, a smaller
    // amount named later doesn't give any back: only the outcome does.
    const openedKes = existing ? -existing.amountKes : 0
    const namedKes = existing && !dispute.refund_amount ? openedKes : disputedKes
    const atStakeKes = paidOut ? 0 : accepted || weWon ? namedKes : Math.max(namedKes, openedKes)
    // The payer can't get back more than they paid, so what refunds and other disputes took isn't at stake again.
    const roomKes = Number(payment.amount_kes) - refunds.reduce((total, r) => total + r.kes, 0) - othersKes
    const debitKes = roundKes(Math.max(0, Math.min(atStakeKes, roomKes)))
    // What should be off the balance, against what is.
    const owedKes = weWon ? 0 : debitKes
    // A dispute first seen after we won it still gets both rows, so the ledger shows what happened.
    const opening = !existing && debitKes > 0
    const changeKes = roundKes(owedKes - (opening ? debitKes : takenKes))
    if (!opening && changeKes === 0) {
      return { amountKes: 0, debited: false, reversed: false, won: weWon, availableAfter: 0, document: null, unsure, othersKes }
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
      othersKes,
    }
  })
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
      body: `Paystack dispute ${disputeId} on ${payment.reference} was ${outcome.won ? "resolved in our favour" : "accepted for less than was taken"}, so the amount is back ${document ? `on the invoice. ${standingText(document)}` : "in the org's balance."}`,
      email: true,
    })
  }
  if (isNew && !outcome.debited && !weWon && !accepted && outcome.othersKes > 0) {
    await alertOpsFinance({
      title: `Another chargeback on ${payment.reference} (org #${payment.org_id})`,
      body: `Paystack dispute ${disputeId}. Nothing more was taken off, because an earlier dispute already holds this payment's money. Answer this one in the Paystack dashboard before its due date too.`,
      email: true,
    })
  }
  return outcome.debited || outcome.reversed
}
