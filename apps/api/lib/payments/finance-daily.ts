import { reconcileDisputes } from "@/lib/payments/disputes"
import { unspentBudgetKes } from "@/lib/payments/funding"
import { alertOpsFinance, notifyCreditReleased } from "@/lib/payments/money-notify"
import { nairobiYesterday, writeDailySpend } from "@/lib/payments/daily-spend"
import { settlePayment, type SettleResult } from "@/lib/payments/settle-payment"
import { reconcileProcessingTransfers, resendPayoutEmails } from "@/lib/payments/payouts"
import { neverOpened } from "@/lib/payments/paystack"
import { reconcileRefunds, reconcileUnsentRefunds } from "@/lib/payments/refunds"
import { prisma } from "@/lib/prisma"

const STALE_MINUTES = 60

/** A page we closed as failed or abandoned can still be paid, so its webhook can go missing too. */
const RECHECK_DAYS = 3
/** ponytail: the newest 100 a night. If more than that close in a day, the oldest wait for their webhook alone. */
const RECHECK_LIMIT = 100
/** The job may run for 300 seconds (`maxDuration` on its route). The re-check starts no new payment after this. */
const RECHECK_UNTIL_MS = 240_000

/** Payments still `initiated` after an hour get verified once more: settled, failed or abandoned. */
export async function reconcileStalePayments(olderThanMinutes = STALE_MINUTES): Promise<Record<SettleResult, number>> {
  const stale = await prisma.payment.findMany({
    where: { status: "initiated", created_at: { lt: new Date(Date.now() - olderThanMinutes * 60_000) } },
    select: { reference: true },
    take: 200,
  })
  return settleAll(stale)
}

/**
 * Payments closed as failed or abandoned are asked about again for a few days, in case the payer went back and paid.
 * Newest first, until `stopAt`; what is left over waits for the next night or its webhook.
 */
export async function recheckClosedPayments(stopAt = Infinity): Promise<Record<SettleResult, number>> {
  const closed = await prisma.payment.findMany({
    where: { status: { in: ["failed", "abandoned"] }, created_at: { gte: new Date(Date.now() - RECHECK_DAYS * 86_400_000) } },
    orderBy: { created_at: "desc" },
    select: { reference: true },
    take: RECHECK_LIMIT,
  })
  // A page that never opened can't have been paid.
  return settleAll(closed, { stopAt, ignore: neverOpened })
}

async function settleAll(
  payments: { reference: string }[],
  { stopAt = Infinity, ignore = () => false }: { stopAt?: number; ignore?: (error: unknown) => boolean } = {},
): Promise<Record<SettleResult, number>> {
  const counts: Record<SettleResult, number> = {
    settled: 0, already_settled: 0, pending: 0, in_progress: 0, failed: 0, abandoned: 0, reversed: 0, amount_mismatch: 0, unknown_reference: 0,
  }
  for (const { reference } of payments) {
    if (Date.now() >= stopAt) break
    try {
      counts[await settlePayment(reference)] += 1
    } catch (error) {
      if (ignore(error)) continue
      console.error(`[finance-daily] reconcile ${reference} failed:`, error)
      counts.pending += 1
    }
  }
  return counts
}

/**
 * A6 "finished under budget" for flights that ended yesterday. The money itself
 * is already available: holdsFunds stops holding once the last day passes.
 * ponytail: keyed on "ended yesterday", so a skipped night skips that notice; the money is still correct.
 */
export async function releaseCompletedCredit(today: Date = new Date()): Promise<{ notified: number }> {
  const ended = await prisma.campaign.findMany({
    where: {
      status: "approved",
      funded_at: { not: null },
      ends_on: new Date(nairobiYesterday(today)),
      org_id: { not: null },
      budget_kes: { not: null },
    },
    select: { id: true, name: true, org_id: true, budget_kes: true },
  })
  let notified = 0
  for (const c of ended) {
    const unspent = await unspentBudgetKes(c.id, Number(c.budget_kes))
    if (unspent <= 0) continue
    await notifyCreditReleased({ orgId: c.org_id!, amountKes: unspent, campaign: { id: c.id, name: c.name }, reason: "completed" })
    notified += 1
  }
  return { notified }
}

/** Counts of everything finance needs a human for (also listed on the ops overview). */
export async function financeAttentionCounts() {
  const hourAgo = new Date(Date.now() - STALE_MINUTES * 60_000)
  const [mismatched, stale, refunds, payouts] = await Promise.all([
    prisma.payment.count({ where: { status: "amount_mismatch" } }),
    prisma.payment.count({ where: { status: "initiated", created_at: { lt: hourAgo } } }),
    prisma.refund.count({ where: { OR: [{ status: { in: ["failed", "needs_attention"] } }, { status: "pending", created_at: { lt: hourAgo } }] } }),
    prisma.payout.count({ where: { status: { in: ["failed", "reversed"] } } }),
  ])
  return { mismatched, stale, refunds, payouts, total: mismatched + stale + refunds + payouts }
}

/** O7: nightly digest, only when something needs attention. */
export async function sendFinanceDigest(): Promise<{ items: number }> {
  const c = await financeAttentionCounts()
  if (c.total > 0) {
    await alertOpsFinance({
      title: `Finance: ${c.total} items need attention`,
      body: `${c.mismatched} payment amount mismatches, ${c.stale} stale payments, ${c.refunds} refunds and ${c.payouts} driver payouts need attention.`,
      email: true,
    })
  }
  return { items: c.total }
}

/** The nightly run, in order (spec §5.3, §5.4, §8.3). */
export async function runFinanceDaily(today: Date = new Date()) {
  // Steps that failed without stopping the rest; the job is then recorded as failed.
  const failedSteps: string[] = []
  const startedAt = Date.now()
  const payments = await reconcileStalePayments()
  const spend = await writeDailySpend(today)
  const credit = await releaseCompletedCredit(today)
  const transfers = await reconcileProcessingTransfers()
  // Refunds made in the Paystack dashboard, or whose webhook never arrived.
  const refunds = await reconcileRefunds().catch((error) => {
    console.error("[finance-daily] refund reconcile failed:", error)
    failedSteps.push("refunds")
    return { imported: 0 }
  })
  // Ours that Paystack never received. Only once the list above was read: that is what matches them.
  const unsentRefunds = await reconcileUnsentRefunds().catch((error) => {
    console.error("[finance-daily] unsent refund check failed:", error)
    failedSteps.push("unsent refunds")
    return { released: 0 }
  })
  // Chargebacks whose webhook never arrived (Paystack stops retrying after 72 h).
  const disputes = await reconcileDisputes().catch((error) => {
    console.error("[finance-daily] dispute reconcile failed:", error)
    failedSteps.push("disputes")
    return { applied: 0 }
  })
  const digest = await sendFinanceDigest()
  // After the money, as emails are slow and nothing waits for them.
  const payoutEmails = await resendPayoutEmails().catch((error) => {
    console.error("[finance-daily] payout emails failed:", error)
    failedSteps.push("payout emails")
    return { checked: 0 }
  })
  // Last: it can use all the time that is left. Refunds and disputes on a payment it settles are read the next night.
  const closedPayments = await recheckClosedPayments(startedAt + RECHECK_UNTIL_MS).catch((error) => {
    console.error("[finance-daily] re-check of closed payments failed:", error)
    failedSteps.push("closed payments")
    return null
  })
  return { payments, spend, credit, transfers, refunds, unsentRefunds, disputes, digest, payoutEmails, closedPayments, failedSteps }
}
