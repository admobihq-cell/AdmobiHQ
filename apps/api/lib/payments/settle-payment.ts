import type { Campaign, Prisma } from "@prisma/client"

import { dueNowKes, nairobiDay } from "@workspace/ops-contracts"

import { restrictionNow } from "@/lib/access/restrictions"
import { loadCompany, sellerOf } from "@/lib/billing/company"
import { documentStanding, recordOnlineMoney, standingText, type DocumentStanding } from "@/lib/billing/documents"
import { EDITABLE_STATUSES, isReadyToSubmit, missingCampaignFields } from "@/lib/campaigns/campaign-store"
import {
  announceCampaignSubmitted,
  markAwaitingArtwork,
  markCampaignSubmitted,
  type SubmittedCampaign,
} from "@/lib/campaigns/submit-campaign"
import { afterBookingPaid, alertBookingNotApplied, bookingContactToReach, tellBookingPaymentWaits } from "@/lib/bookings/booking-notify"
import { availableKes, flightEnded, lockOrg, unspentBudgetKes } from "@/lib/payments/funding"
import { bookSlots, lockCampaign, type SlotRefusal } from "@/lib/slots/slot-store"
import {
  alertOpsFinance,
  notifyDocumentPaid,
  notifyPaymentFailed,
  notifyPaymentMismatch,
  notifyPaymentNotApplied,
  notifyPaymentReceived,
} from "@/lib/payments/money-notify"
import { fromSubunit, toSubunit, verifyTransaction, type PaystackTx } from "@/lib/payments/paystack"
import { prisma } from "@/lib/prisma"

export type SettleResult =
  | "settled"
  | "already_settled"
  /** Nobody has paid on its page yet. */
  | "pending"
  /** Paystack is charging them now, or waiting for them to approve it. */
  | "in_progress"
  | "failed"
  | "abandoned"
  /** Paid, and the money went back to the payer before we recorded it. */
  | "reversed"
  | "amount_mismatch"
  | "unknown_reference"

/** Paystack reports an unpaid checkout as "abandoned" from the moment it is
 * initialised, so a young one is still in progress (M-Pesa gives the payer
 * 180 s; a card payer may take longer). Only call it abandoned after this. */
const ABANDON_AFTER_MS = 30 * 60_000
const REVERSED = "Paystack reversed this payment before it was recorded"

export function invoiceNumber(paymentId: number, paidAt: Date): string {
  return `INV-${nairobiDay(paidAt).slice(0, 4)}-${String(paymentId).padStart(6, "0")}`
}

/** `awaitingArtwork`: paid for and holding its space, but it can't go to review yet. */
export type FundResult = { ok: true; awaitingArtwork?: true } | { ok: false; reason: "unfunded" | "changed" | "incomplete" | "suspended" } | ({ ok: false } & SlotRefusal)

/**
 * Funds `campaign` from the org's available balance and books its screen space, both or neither.
 * Takes the org, campaign and area locks in that order, so it must run inside a transaction.
 * Re-reads the campaign under the lock so a concurrent submit can't fund it twice, and so the space
 * booked is for the campaign as it is now, not as it was when checkout opened. "changed" means it was
 * paid for or stopped being editable in the meantime, so there is nothing to fund. "incomplete" means
 * it lost something a submission needs (its artwork, say) since the caller last looked.
 * "suspended" means the organization is: nothing of its may start, and money already paid stays in its balance.
 * With `artworkLater`, a campaign ops booked for a customer may be paid for before its artwork arrives.
 * A start date that has passed moves to today: all of the budget is booked and charged from here on.
 */
export async function fundAndBook(
  tx: Prisma.TransactionClient,
  campaign: Pick<Campaign, "id" | "org_id">,
  opts: { artworkLater?: boolean } = {},
): Promise<FundResult> {
  if (campaign.org_id == null) return { ok: false, reason: "unfunded" }
  await lockOrg(tx, campaign.org_id)
  // The advertiser deleted the org with a checkout still open: nobody is left to run a campaign for.
  const org = await tx.advertiserOrg.findUnique({ where: { id: campaign.org_id }, select: { deleted_at: true } })
  if (!org || org.deleted_at) return { ok: false, reason: "changed" }
  // Placing a suspension takes the same lock, so one that was saved first is always seen here.
  if (await restrictionNow("org", campaign.org_id, tx)) return { ok: false, reason: "suspended" }
  const current = await lockCampaign(tx, campaign.id)
  if (current.funded_at || !EDITABLE_STATUSES.has(current.status)) return { ok: false, reason: "changed" }
  const awaitingArtwork = !(await isReadyToSubmit(tx, current))
  if (awaitingArtwork && !(opts.artworkLater && current.booked_by_ops_id && missingCampaignFields(current).length === 0)) {
    return { ok: false, reason: "incomplete" }
  }
  // A flight that is already over wouldn't hold the money it was funded with.
  if (current.budget_kes == null || flightEnded(current)) return { ok: false, reason: "unfunded" }
  // A campaign that already ran for part of its flight has paid for that part.
  const neededKes = await unspentBudgetKes(current.id, Number(current.budget_kes), tx)
  if ((await availableKes(tx, campaign.org_id)) < neededKes) return { ok: false, reason: "unfunded" }
  const today = new Date(nairobiDay(new Date()))
  const starts_on = current.starts_on && current.starts_on < today ? today : current.starts_on
  const refusal = await bookSlots(tx, { ...current, starts_on })
  if (refusal) return { ok: false, ...refusal }
  await tx.campaign.update({ where: { id: campaign.id }, data: { funded_at: new Date(), starts_on } })
  return awaitingArtwork ? { ok: true, awaitingArtwork } : { ok: true }
}

/** The verified Paystack object minus card/customer PII (spec §11). */
function redact(tx: PaystackTx): Prisma.InputJsonValue {
  const { authorization: _a, customer: _c, ...rest } = tx as PaystackTx & {
    authorization?: unknown
    customer?: unknown
  }
  return rest as Prisma.InputJsonValue
}

type Outcome =
  /** Paid an invoice ops sent. */
  | { result: "settled"; changed: true; document: DocumentStanding; paidAt: Date; amountKes: number }
  | { result: Exclude<SettleResult, "settled" | "failed" | "abandoned" | "reversed" | "amount_mismatch">; changed: false }
  | { result: "failed" | "abandoned" | "reversed" | "amount_mismatch"; changed: boolean }
  | {
      result: "settled"
      changed: true
      document?: undefined
      invoiceNumber: string
      submitted: SubmittedCampaign | null
      /** An ops booking that is paid for and now waits for its artwork. */
      awaitingArtwork: boolean
      /** Still owed to fund the campaign when this payment wasn't enough; null otherwise. */
      shortKes: number | null
      /** The money covered it, but the space was gone by the time it arrived. */
      refusal: SlotRefusal | null
      /** Whose ban or suspension kept the campaign from starting, or the money from being wanted. */
      restricted: "org" | "payer" | null
      /** That is why this campaign didn't start; not one that was already running. */
      heldBack: boolean
      campaign: { id: number; name: string; bookedByOps: boolean } | null
    }

/**
 * The only function that moves money in (spec §5.3). The webhook, the status
 * poll and the nightly cron all call it; it is safe to call any number of
 * times, concurrently, for the same reference.
 * `quiet`: the payer is at checkout again, so don't tell them that the earlier page came to nothing.
 */
export async function settlePayment(reference: string, { quiet = false } = {}): Promise<SettleResult> {
  const payment = await prisma.payment.findUnique({ where: { reference } })
  if (!payment) return "unknown_reference"
  if (payment.status === "success") return "already_settled"
  if (payment.status === "amount_mismatch") return "amount_mismatch"

  // Verify before taking any lock: an HTTP call must not hold a row lock or
  // run inside the interactive transaction's timeout. Concurrent callers both
  // verify (read-only) and then serialise on the row lock below.
  const ps = await verifyTransaction(reference)

  // Read outside the transaction, and never a reason not to credit money: without it the receipt prints the current details.
  const seller = await loadCompany().then(sellerOf).catch((error) => {
    console.error("[settle-payment] couldn't read company details:", error)
    return null
  })

  const outcome: Outcome = await prisma.$transaction(
    async (tx) => {
      const [row] = await tx.$queryRaw<{ status: string; failure_reason: string | null }[]>`
        SELECT status, failure_reason FROM payments WHERE reference = ${reference} FOR UPDATE`
      if (!row) return { result: "unknown_reference", changed: false }
      if (row.status === "success") return { result: "already_settled", changed: false }
      if (row.status === "amount_mismatch") return { result: "amount_mismatch", changed: false }

      const abandoned =
        ps.status === "abandoned" && Date.now() - payment.created_at.getTime() > ABANDON_AFTER_MS
      if (ps.status === "failed" || abandoned) {
        const status = ps.status as "failed" | "abandoned"
        // Closed already. The nightly check asks again, and the two words can swap: not news for the payer.
        if (row.status !== "initiated") return { result: status, changed: false }
        await tx.payment.update({
          where: { reference },
          data: { status, failure_reason: ps.gateway_response, raw_event: redact(ps) },
        })
        return { result: status, changed: true }
      }
      if (ps.status === "reversed") {
        // The money came and went. Nothing was credited, so nothing comes off.
        if (row.failure_reason === REVERSED) return { result: "reversed", changed: false }
        await tx.payment.update({ where: { reference }, data: { status: "failed", failure_reason: REVERSED, raw_event: redact(ps) } })
        return { result: "reversed", changed: true }
      }
      if (ps.status === "abandoned") return { result: "pending", changed: false }
      // ongoing, pending, processing, queued, or a word we don't know: money may be moving.
      if (ps.status !== "success") return { result: "in_progress", changed: false }

      // Before the ledger row, whose foreign key takes a weaker lock on the same org: two payments settling
      // together would each hold that one and wait for the other.
      await lockOrg(tx, payment.org_id)
      const documentId = payment.billing_document_id
      // An invoice takes what was really received. A top-up or campaign waits for a person instead.
      const amountKes = documentId !== null && ps.amount > 0 ? fromSubunit(ps.amount) : Number(payment.amount_kes)
      if (ps.currency !== "KES" || ps.amount !== toSubunit(amountKes)) {
        await tx.payment.update({
          where: { reference },
          data: {
            status: "amount_mismatch",
            failure_reason: `Paystack reported ${ps.amount} ${ps.currency}, expected ${toSubunit(Number(payment.amount_kes))} KES`,
            raw_event: redact(ps),
          },
        })
        return { result: "amount_mismatch", changed: true }
      }

      const paidAt = ps.paid_at ? new Date(ps.paid_at) : new Date()
      const success = {
        status: "success",
        channel: ps.channel,
        provider_fee_kes: ps.fees != null ? fromSubunit(ps.fees) : null,
        paid_at: paidAt,
        provider_tx_id: BigInt(ps.id),
        raw_event: redact(ps),
        failure_reason: null,
      }

      // An invoice ops sent: the money goes on that document and nowhere else. No top-up, no receipt number, no
      // campaign. It is recorded in full even if the invoice was voided or paid another way meanwhile.
      if (documentId !== null) {
        const document = await recordOnlineMoney(tx, documentId, {
          paymentId: payment.id,
          amountKes,
          channel: ps.channel,
          reference,
          at: paidAt,
          note: ps.channel === "card" ? "Paid online by card" : "Paid online",
        })
        await tx.payment.update({ where: { reference }, data: { ...success, amount_kes: amountKes } })
        return { result: "settled", changed: true, document, paidAt, amountKes }
      }

      const campaign = payment.campaign_id
        ? await tx.campaign.findUnique({
            where: { id: payment.campaign_id },
            select: { id: true, name: true, org_id: true, status: true, booked_by_ops_id: true, funded_at: true },
          })
        : null

      const ledger = await tx.walletTransaction.create({
        data: {
          org_id: payment.org_id,
          campaign_id: campaign?.id ?? null,
          kind: "top_up",
          amount_kes: amountKes,
          provider: "paystack",
          reference,
          description: campaign ? `Payment for campaign #${campaign.id}` : "Account top-up",
          occurred_at: paidAt,
          created_by: null,
        },
      })

      const number = invoiceNumber(payment.id, paidAt)
      const day = new Date(nairobiDay(paidAt))
      await tx.invoice.create({
        data: {
          org_id: payment.org_id,
          campaign_id: campaign?.id ?? null,
          number,
          period_start: day,
          period_end: day,
          issued_on: day,
          due_on: day,
          subtotal_kes: amountKes,
          tax_kes: 0,
          total_kes: amountKes,
          status: "paid",
          paid_at: paidAt,
          seller: seller ?? undefined,
          lines: [
            {
              description: campaign ? `Campaign #${campaign.id} budget: ${campaign.name}` : "Account top-up",
              amountKes,
            },
          ],
        },
      })

      await tx.payment.update({
        where: { reference },
        data: { ...success, wallet_transaction_id: ledger.id },
      })

      let submitted: SubmittedCampaign | null = null
      let awaitingArtwork = false
      // Still to pay when the payment wasn't enough to fund the campaign (a balance below zero, or a
      // budget raised after checkout opened). Read under the same lock, so the notice can't disagree.
      let shortKes: number | null = null
      let refusal: SlotRefusal | null = null
      // A page opened before a ban or suspension can still be paid. The money stays in the balance and nothing starts.
      const restricted = (await restrictionNow("org", payment.org_id, tx))
        ? ("org" as const)
        : payment.created_by && campaign && (await restrictionNow("customer", payment.created_by, tx))
          ? ("payer" as const)
          : null
      if (!restricted && campaign && EDITABLE_STATUSES.has(campaign.status)) {
        const funded = await fundAndBook(tx, campaign, { artworkLater: true })
        if (funded.ok && funded.awaitingArtwork) {
          await markAwaitingArtwork(tx, campaign.id)
          awaitingArtwork = true
        } else if (funded.ok) {
          submitted = await markCampaignSubmitted(tx, campaign.id)
        } else if ("maxBudgetKes" in funded) {
          refusal = { reason: funded.reason, maxBudgetKes: funded.maxBudgetKes }
        } else if (funded.reason === "unfunded") {
          const { budget_kes } = await tx.campaign.findUniqueOrThrow({ where: { id: campaign.id }, select: { budget_kes: true } })
          shortKes = dueNowKes(await unspentBudgetKes(campaign.id, Number(budget_kes ?? 0), tx), await availableKes(tx, payment.org_id))
        } else if (funded.reason === "incomplete") {
          shortKes = 0 // Nothing left to pay: the notice asks them to submit it again.
        }
        // "changed": paid for another way already. The advertiser may be editing it, so it is left
        // alone and this money is credit.
      }

      return {
        result: "settled",
        changed: true,
        invoiceNumber: number,
        submitted,
        awaitingArtwork,
        shortKes,
        refusal,
        restricted,
        heldBack: restricted !== null && campaign !== null && !campaign.funded_at && EDITABLE_STATUSES.has(campaign.status),
        campaign: campaign ? { id: campaign.id, name: campaign.name, bookedByOps: campaign.booked_by_ops_id != null } : null,
      }
    },
    // The serverless pool has one connection: a concurrent webhook and status
    // poll queue for it, so wait rather than fail at the 2 s default.
    { maxWait: 10_000, timeout: 20_000 },
  )

  if (outcome.changed) {
    const amountKes = Number(payment.amount_kes)
    if (outcome.result === "settled" && outcome.document) {
      await notifyDocumentPaid({
        orgId: payment.org_id,
        payerUserId: payment.created_by,
        amountKes: outcome.amountKes,
        channel: ps.channel,
        paidAt: outcome.paidAt,
        document: outcome.document,
      })
      if (outcome.amountKes !== amountKes) {
        await alertOpsFinance({
          title: `Different amount paid on ${outcome.document.number}: ${outcome.amountKes} KES, not ${amountKes}`,
          body: `Payment ${reference} asked for ${amountKes} KES and Paystack received ${outcome.amountKes} KES. What was received is on the invoice. ${standingText(outcome.document)}`,
          email: true,
        })
      }
    } else if (outcome.result === "settled") {
      const org = await prisma.advertiserOrg.findUnique({ where: { id: payment.org_id }, select: { name: true, deleted_at: true } })
      if (org?.deleted_at) {
        await alertOpsFinance({
          title: `Refund needed: ${amountKes} KES paid for a deleted organization`,
          body: `${org.name} (org #${payment.org_id}) was deleted before payment ${reference} arrived. Nobody can use the money, so refund it from Finances.`,
          email: true,
        })
      }
      // Paid from the booking link, which nobody signs in to: they hear it from us, not from an inbox.
      const promised = outcome.restricted === "org" && outcome.campaign?.bookedByOps && !payment.created_by ? outcome.campaign.id : null
      if (outcome.restricted && !org?.deleted_at) {
        const waiting = outcome.heldBack && outcome.campaign ? ` "${outcome.campaign.name}" (campaign #${outcome.campaign.id}) was not started.` : ""
        const contact = promised === null ? "" : ` ${await bookingContactToReach(promised)}`
        await alertOpsFinance({
          title: `Payment from a restricted ${outcome.restricted === "org" ? "organization" : "person"}: ${amountKes} KES, ${org?.name ?? `org #${payment.org_id}`}`,
          body: `Payment ${reference} was opened before the ${outcome.restricted === "org" ? "organization was suspended" : "payer was banned or suspended"}.${waiting} The money is in the organization's balance (org #${payment.org_id}): keep it there, or refund it from Finances.${contact}`,
          email: true,
        })
      }
      await notifyPaymentReceived({
        orgId: payment.org_id,
        payerUserId: payment.created_by,
        amountKes,
        channel: ps.channel,
        invoiceNumber: outcome.invoiceNumber,
        // Then it is only money in the balance, and that is what the payer is told. Someone with a booking link has
        // no balance to open: their receipt names the booking.
        campaign: outcome.restricted && promised === null ? null : outcome.campaign,
        heldBack: promised !== null,
      })
      if (promised !== null) await tellBookingPaymentWaits(promised, amountKes)
      if (outcome.submitted) {
        await announceCampaignSubmitted(outcome.submitted, { userId: payment.created_by })
      } else if (outcome.campaign && !outcome.awaitingArtwork && !outcome.restricted) {
        if (outcome.campaign.bookedByOps) await alertBookingNotApplied(outcome.campaign, amountKes)
        await notifyPaymentNotApplied({ orgId: payment.org_id, amountKes, campaign: outcome.campaign, shortKes: outcome.shortKes, refusal: outcome.refusal })
      }
      if (outcome.campaign?.bookedByOps && (outcome.submitted || outcome.awaitingArtwork)) {
        await afterBookingPaid(outcome.campaign.id, { needsArtwork: outcome.awaitingArtwork })
      }
    } else if (outcome.result === "amount_mismatch") {
      await notifyPaymentMismatch({ orgId: payment.org_id, payerUserId: payment.created_by, reference })
    } else if (outcome.result === "reversed") {
      const document = payment.billing_document_id === null ? null : await documentStanding(prisma, payment.billing_document_id)
      await alertOpsFinance({
        title: `Payment reversed before it was recorded: ${amountKes} KES on ${document?.number ?? `org #${payment.org_id}`}`,
        body: `Paystack says ${reference} was paid and then refunded or charged back. Nothing was added to ${document ? `the invoice. ${standingText(document)}` : "the org's balance."} Check it in the Paystack dashboard.`,
        email: true,
      })
    } else if (!quiet) {
      await notifyPaymentFailed({
        orgId: payment.org_id,
        payerUserId: payment.created_by,
        abandoned: outcome.result === "abandoned",
        campaign: payment.campaign_id
          ? await prisma.campaign
              .findUnique({ where: { id: payment.campaign_id }, select: { id: true, name: true } })
              .catch(() => null)
          : null,
        documentNumber: payment.billing_document_id
          ? await prisma.billingDocument
              .findUnique({ where: { id: payment.billing_document_id }, select: { number: true } })
              .then((doc) => doc?.number ?? null)
              .catch(() => null)
          : null,
      })
    }
  }

  return outcome.result
}
