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

/**
 * charge.dispute.* webhooks: a payer asked their bank for the money back (a chargeback).
 * The event is only a trigger: the dispute is re-read from Paystack.
 *
 * The disputed amount comes off the org's balance as soon as the dispute opens, so the
 * advertiser can't spend or refund money the bank may take back. It goes back on only if
 * Paystack resolves the dispute in our favour (`declined`); any other outcome keeps it off.
 * Idempotent: both ledger references are unique.
 */
export async function handleDisputeEvent(event: string, data: Record<string, unknown>): Promise<void> {
  const disputeId = Number(data.id)
  if (!Number.isSafeInteger(disputeId) || disputeId <= 0) {
    console.warn(`[disputes] ${event} without a dispute id`)
    return
  }
  await applyDispute(await paystackGet<PaystackDispute>(`/dispute/${disputeId}`))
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

/** Debit on open, credit back if we won, each at most once. True when it wrote a ledger row. */
async function applyDispute(dispute: PaystackDispute): Promise<boolean> {
  const disputeId = dispute.id
  const paymentReference = dispute.transaction?.reference
  const payment = paymentReference ? await prisma.payment.findUnique({ where: { reference: paymentReference } }) : null
  if (!payment) {
    console.warn(`[disputes] dispute ${disputeId} is for a payment we don't have (${paymentReference ?? "no reference"})`)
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

  const outcome = await prisma.$transaction(async (tx) => {
    await lockOrg(tx, payment.org_id)
    const existing = await tx.walletTransaction.findUnique({ where: { reference }, select: { amount_kes: true } })
    // The payer can't get back more than they paid, so what was already refunded isn't at stake again.
    // An accepted chargeback is paid back as a Paystack refund: if that was imported first, it is this money.
    const refunds = await tx.refund.findMany({
      where: { payment_id: payment.id, status: { not: "failed" } },
      select: { amount_kes: true, reference: true },
    })
    const sum = (rows: typeof refunds) => rows.reduce((total, r) => total + Number(r.amount_kes), 0)
    const imported = accepted ? sum(refunds.filter((r) => r.reference.startsWith("ps-refund-"))) : 0
    const debitKes = existing
      ? -Number(existing.amount_kes)
      : Math.round(Math.max(0, Math.min(disputedKes - imported, Number(payment.amount_kes) - sum(refunds))) * 100) / 100
    if (debitKes === 0) return { debitKes, debited: false, reversed: false, availableAfter: 0 }
    const debit = await tx.walletTransaction.createMany({
      data: [{
        org_id: payment.org_id,
        kind: "adjustment",
        amount_kes: -debitKes,
        provider: "paystack",
        reference,
        description: `Chargeback disputed on payment ${payment.reference}`,
        occurred_at: new Date(),
      }],
      skipDuplicates: true,
    })
    const reversal = weWon
      ? await tx.walletTransaction.createMany({
          data: [{
            org_id: payment.org_id,
            kind: "adjustment",
            amount_kes: debitKes,
            provider: "paystack",
            reference: `${reference}-reversal`,
            description: `Chargeback on payment ${payment.reference} resolved in Admobi's favour`,
            occurred_at: new Date(),
          }],
          skipDuplicates: true,
        })
      : { count: 0 }
    return { debitKes, debited: debit.count > 0, reversed: reversal.count > 0, availableAfter: await availableKes(tx, payment.org_id) }
  })

  if (outcome.debited) {
    await alertOpsFinance({
      title: `Chargeback opened: ${outcome.debitKes} KES on ${payment.reference} (org #${payment.org_id})`,
      body: `Paystack dispute ${disputeId}. ${outcome.debitKes} KES was taken off the org's balance until it is resolved; available is now ${outcome.availableAfter} KES.${outcome.availableAfter < 0 ? " That is below zero: the money was already held for or spent on campaigns." : ""} Answer the dispute in the Paystack dashboard before its due date.`,
      email: true,
    })
  }
  if (outcome.reversed) {
    await alertOpsFinance({
      title: `Chargeback won: ${outcome.debitKes} KES back on org #${payment.org_id}`,
      body: `Paystack dispute ${disputeId} on ${payment.reference} was resolved in our favour, so the amount is back in the org's balance.`,
      email: true,
    })
  }
  return outcome.debited || outcome.reversed
}
