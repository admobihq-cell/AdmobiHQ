import type { DriverProfile } from "@prisma/client"
import { canSendPayout, estimateTransferFeeKes } from "@workspace/ops-contracts"

import { payoutsHeld } from "@/lib/access/restrictions"
import { assertNotPaused } from "@/lib/pauses"
import { emailPayout, alertOpsFinance, notifyPayoutUpdate } from "@/lib/payments/money-notify"
import {
  bulkTransfer,
  createTransferRecipient,
  fromSubunit,
  getKesBalance,
  listKesBanks,
  PaystackError,
  toPaystackMpesaNumber,
  toSubunit,
  verifyTransfer,
} from "@/lib/payments/paystack"
import { prisma } from "@/lib/prisma"

const BULK_LIMIT = 100
const BULK_SPACING_MS = 5_000
const ON_HOLD = "On hold"
const roundKes = (value: number) => Math.round(value * 100) / 100

/** Paystack wants ≥ 5 s between bulk calls. Exported so tests can skip the wait. */
export const timing = { wait: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)) }

export class InsufficientBalanceError extends Error {
  constructor(
    public balanceKes: number,
    public requiredKes: number,
  ) {
    super("Paystack balance too low")
  }
}

/** "adm-payout-42-202611". The same reference is reused on retry, which Paystack treats as idempotent. */
export function transferReference(payoutId: number, periodMonth: Date): string {
  const yyyymm = periodMonth.toISOString().slice(0, 7).replace("-", "")
  return `adm-payout-${payoutId}-${yyyymm}`
}

export { estimateTransferFeeKes }

const methodOf = (p: Pick<DriverProfile, "payout_method">): "mpesa" | "bank" | null =>
  p.payout_method === "mpesa" || p.payout_method === "bank" ? p.payout_method : null

async function bankCodeForName(name: string | null): Promise<string | null> {
  const wanted = name?.trim().toLowerCase()
  if (!wanted) return null
  return (await listKesBanks()).find((b) => b.name.trim().toLowerCase() === wanted)?.code ?? null
}

/** Creates the Paystack transfer recipient on first use and stores its code. */
export async function ensureRecipient(profile: DriverProfile): Promise<string> {
  if (profile.paystack_recipient_code) return profile.paystack_recipient_code
  const name = profile.full_name?.trim() || `Driver ${profile.id}`
  const method = methodOf(profile)
  let recipient: { recipientCode: string }
  if (method === "mpesa" && profile.payout_mpesa_msisdn) {
    recipient = await createTransferRecipient({
      type: "mobile_money",
      name,
      accountNumber: toPaystackMpesaNumber(profile.payout_mpesa_msisdn),
      bankCode: "MPESA",
    })
  } else if (method === "bank" && profile.payout_bank_account) {
    // Profiles saved before the bank picker have a typed name only: match it to Paystack's list.
    const bankCode = profile.payout_bank_code ?? (await bankCodeForName(profile.payout_bank_name))
    if (!bankCode) throw new Error(`Bank "${profile.payout_bank_name ?? "?"}" not recognised by Paystack; set the bank again`)
    recipient = await createTransferRecipient({
      type: "kepss",
      name,
      accountNumber: profile.payout_bank_account.replace(/\s+/g, ""),
      bankCode,
    })
  } else {
    throw new Error("Payout details are incomplete")
  }
  // Only store it if the details haven't changed in the meantime.
  await prisma.driverProfile.updateMany({
    where: {
      id: profile.id,
      payout_method: profile.payout_method,
      payout_mpesa_msisdn: profile.payout_mpesa_msisdn,
      payout_bank_account: profile.payout_bank_account,
      payout_bank_code: profile.payout_bank_code,
      payout_bank_name: profile.payout_bank_name,
    },
    data: { paystack_recipient_code: recipient.recipientCode },
  })
  return recipient.recipientCode
}

/** Approved drivers with usable payout details, for a payout run. */
export function eligibleDriverProfiles() {
  return prisma.driverProfile.findMany({
    where: {
      status: "approved",
      OR: [
        { payout_method: "mpesa", payout_mpesa_msisdn: { not: null } },
        { payout_method: "bank", payout_bank_account: { not: null } },
      ],
    },
    orderBy: { full_name: "asc" },
  })
}

type ClaimedPayout = {
  id: number
  reference: string
  amount_kes: number
  before: { status: string; reference: string | null; transfer_code: string | null; paid_at: string | null; fee_kes: number | null; failure_reason: string | null }
}

/** Puts a claimed payout back as it was. Only for one that never went to Paystack. */
async function unclaim({ id, reference, before }: Pick<ClaimedPayout, "id" | "reference" | "before">): Promise<void> {
  await prisma.$executeRaw`
    UPDATE payouts
    SET status = ${before.status}, reference = ${before.reference}, transfer_code = ${before.transfer_code},
        paid_at = ${before.paid_at}::timestamp, fee_kes = ${before.fee_kes}::numeric, failure_reason = ${before.failure_reason}, updated_at = now()
    WHERE id = ${id} AND reference = ${reference} AND status = 'processing'`
}

/** Saves typed amounts as `pending` rows for the month. Rows already sent are left alone. */
export async function savePayoutRun(
  periodMonth: string,
  items: { driverProfileId: number; amountKes: number }[],
  opsEmail: string,
): Promise<{ saved: number; skipped: { driverProfileId: number; reason: string }[] }> {
  const month = new Date(`${periodMonth}-01T00:00:00Z`)
  const eligible = new Map((await eligibleDriverProfiles()).map((p) => [p.id, p]))
  const skipped: { driverProfileId: number; reason: string }[] = []
  let saved = 0
  for (const item of items) {
    if (!eligible.has(item.driverProfileId)) {
      skipped.push({ driverProfileId: item.driverProfileId, reason: "Not an approved driver with payout details" })
      continue
    }
    const amount_kes = roundKes(item.amountKes)
    const taken = await prisma.$transaction(
      async (tx) => {
        // One save per driver at a time: two people saving the same month would both find no row and
        // create one each, and the driver would be paid twice.
        await tx.$queryRaw`SELECT id FROM driver_profiles WHERE id = ${item.driverProfileId} FOR UPDATE`
        const existing = await tx.payout.findFirst({
          where: { driver_profile_id: item.driverProfileId, period_month: month },
        })
        if (!existing) {
          await tx.payout.create({
            data: { driver_profile_id: item.driverProfileId, amount_kes, period_month: month, provider: "paystack", initiated_by_email: opsEmail },
          })
          return null
        }
        const { count } = await tx.payout.updateMany({
          where: { id: existing.id, status: "pending" },
          data: { amount_kes, initiated_by_email: opsEmail },
        })
        return count ? null : existing.status === "pending" ? "being sent" : existing.status
      },
      { maxWait: 10_000, timeout: 20_000 },
    )
    if (taken) skipped.push({ driverProfileId: item.driverProfileId, reason: `Already ${taken}` })
    else saved += 1
  }
  return { saved, skipped }
}

/**
 * Sends `pending` (or `failed` or `reversed`, for a retry) payouts through Paystack bulk
 * transfers (spec §8.3). Rows move to `processing` BEFORE Paystack is called,
 * which is what lets the transfer-approval URL say yes to them and no to
 * anything else.
 * A driver on hold is skipped and their row stays as it was, so what we owe still shows. The hold is read three
 * times: before asking Paystack for anything, in the claim itself, and again before each batch leaves.
 */
export async function disburse(
  payoutIds: number[],
  opsEmail: string,
): Promise<{ queued: number; skipped: { id: number; reason: string }[] }> {
  await assertNotPaused("payouts")
  const rows = await prisma.payout.findMany({ where: { id: { in: payoutIds } }, include: { driverProfile: true } })
  const skipped: { id: number; reason: string }[] = []
  for (const id of payoutIds) if (!rows.some((r) => r.id === id)) skipped.push({ id, reason: "Not found" })

  const held = await payoutsHeld(rows.flatMap((r) => r.driverProfile?.clerk_user_id ?? []))
  const sendable = rows.filter((r) => {
    if (!canSendPayout(r.status)) return skipped.push({ id: r.id, reason: `Already ${r.status}` }) && false
    if (!r.driverProfile) return skipped.push({ id: r.id, reason: "Legacy payout with no driver profile" }) && false
    if (held.has(r.driverProfile.clerk_user_id)) return skipped.push({ id: r.id, reason: ON_HOLD }) && false
    if (!methodOf(r.driverProfile)) return skipped.push({ id: r.id, reason: "No payout method" }) && false
    if (!(Number(r.amount_kes) > 0)) return skipped.push({ id: r.id, reason: "Amount must be above zero" }) && false
    return true
  })
  if (!sendable.length) return { queued: 0, skipped }

  const requiredKes = roundKes(
    sendable.reduce((sum, r) => sum + Number(r.amount_kes) + estimateTransferFeeKes(methodOf(r.driverProfile!)!, Number(r.amount_kes)), 0),
  )
  const balanceKes = await getKesBalance()
  if (balanceKes < requiredKes) throw new InsufficientBalanceError(balanceKes, requiredKes)

  // One recipient per driver, however many months are being paid.
  const recipients = new Map<number, string>()
  const ready: typeof sendable = []
  for (const r of sendable) {
    const profile = r.driverProfile!
    try {
      if (!recipients.has(profile.id)) recipients.set(profile.id, await ensureRecipient(profile))
      ready.push(r)
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Couldn't create the Paystack recipient"
      await prisma.payout.update({
        where: { id: r.id },
        // A reversed payout stays reversed: its old reference is used up, and only that status gets a new one.
        data: { status: r.status === "reversed" ? "reversed" : "failed", failure_reason: reason },
      })
      skipped.push({ id: r.id, reason })
    }
  }

  // Claim every row in one statement: two Disburse presses can't both send one.
  // The reference is kept on retry (Paystack treats a reused reference as the same transfer), except
  // for a reversed one: that transfer completed and came back, so paying again is a new transfer.
  // The amount is read back too, in case the run was saved again since we loaded it. So is the row as it was, to
  // put it back if a hold arrives before it is sent.
  const claimed = new Map(
    (
      await prisma.$queryRaw<ClaimedPayout[]>`
        WITH before AS (
          SELECT p.id, p.status, p.reference, p.transfer_code, p.paid_at, p.fee_kes, p.failure_reason
          FROM payouts p JOIN driver_profiles d ON d.id = p.driver_profile_id
          WHERE p.id = ANY(${ready.map((r) => r.id)}::int[]) AND p.status IN ('pending', 'failed', 'reversed')
            AND NOT EXISTS (
              SELECT 1 FROM account_restrictions h
              WHERE h.subject_type = 'driver' AND h.subject_id = d.clerk_user_id AND h.kind = 'payout_hold'
                AND h.lifted_at IS NULL AND (h.ends_at IS NULL OR h.ends_at > now() AT TIME ZONE 'UTC'))
          FOR UPDATE OF p
        )
        UPDATE payouts
        SET status = 'processing',
            reference = CASE WHEN payouts.status = 'reversed'
              THEN 'adm-payout-' || payouts.id || '-' || to_char(period_month, 'YYYYMM') || '-r' || to_char(now(), 'YYMMDDHH24MISS')
              ELSE COALESCE(payouts.reference, 'adm-payout-' || payouts.id || '-' || to_char(period_month, 'YYYYMM')) END,
            transfer_code = CASE WHEN payouts.status = 'reversed' THEN NULL ELSE payouts.transfer_code END,
            paid_at = NULL, fee_kes = NULL,
            provider = 'paystack', failure_reason = NULL, initiated_by_email = ${opsEmail}, updated_at = now()
        FROM before WHERE payouts.id = before.id
        RETURNING payouts.id, payouts.reference, payouts.amount_kes::float8 AS amount_kes, to_jsonb(before) AS before`
    ).map((row) => [row.id, row]),
  )
  const heldSince = claimed.size < ready.length ? await payoutsHeld(ready.map((r) => r.driverProfile!.clerk_user_id)) : new Set<string>()
  const queued = ready.flatMap((r) => {
    const row = claimed.get(r.id)
    if (!row) {
      skipped.push({ id: r.id, reason: heldSince.has(r.driverProfile!.clerk_user_id) ? ON_HOLD : "Already being sent" })
      return []
    }
    return [{
      id: r.id,
      amountKes: Number(row.amount_kes),
      recipient: recipients.get(r.driverProfile!.id)!,
      reference: row.reference,
      driverUserId: r.driverProfile!.clerk_user_id,
      before: row.before,
    }]
  })

  let sent = queued.length
  for (let i = 0; i < queued.length; i += BULK_LIMIT) {
    if (i > 0) await timing.wait(BULK_SPACING_MS)
    const batch = queued.slice(i, i + BULK_LIMIT)
    // Batches wait for each other, which is long enough for a hold to be placed. Nothing of these has left yet. If
    // the read fails we can't know, so the whole batch is put back rather than sent or left looking sent.
    const heldNow = await payoutsHeld(batch.map((q) => q.driverUserId)).catch((error: unknown) => {
      console.error("[payouts] couldn't check for holds:", error)
      return null
    })
    const chunk = heldNow ? batch.filter((q) => !heldNow.has(q.driverUserId)) : []
    for (const q of batch) {
      if (chunk.includes(q)) continue
      // If this fails the row reads as sent until the nightly check finds that Paystack never had it.
      await unclaim(q).catch((error: unknown) => console.error(`[payouts] couldn't put back payout ${q.id}:`, error))
      sent -= 1
      skipped.push({ id: q.id, reason: heldNow ? ON_HOLD : "Couldn't check for a payout hold. Try again." })
    }
    if (chunk.length === 0) continue
    try {
      // transfer_code is stored from the transfer.* webhook, which carries it too.
      await bulkTransfer(
        chunk.map((q) => ({ amountKes: q.amountKes, recipient: q.recipient, reference: q.reference, reason: "Admobi driver payout" })),
      )
    } catch (error) {
      console.error("[payouts] bulk transfer failed:", error)
      // A Paystack 4xx means the batch was refused outright; anything else is
      // unknown, so the rows stay processing and the cron verifies them.
      if (error instanceof PaystackError && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429) {
        const reason = `Paystack refused the transfer: ${error.message}`.slice(0, 500)
        await prisma.payout.updateMany({
          where: { reference: { in: chunk.map((q) => q.reference) }, status: "processing" },
          data: { status: "failed", failure_reason: reason },
        })
        // Refused rows were never sent: report them as skipped, not queued.
        sent -= chunk.length
        for (const q of chunk) skipped.push({ id: q.id, reason })
      }
    }
  }

  return { queued: sent, skipped }
}

/**
 * Transfer-approval URL check (spec §8.4): indexed lookups, no Paystack call.
 * A bulk transfer may arrive as an array of transfers; the batch is approved
 * only if every item is a payout we queued, with its exact amount. Paystack says the request carries the
 * payload that started the transfer, which for a bulk one wraps the list in `transfers`.
 */
export async function approveTransfer(body: unknown): Promise<boolean> {
  const batch = (body as { transfers?: unknown } | null)?.transfers
  const items = (Array.isArray(body) ? body : Array.isArray(batch) ? batch : [body]) as { reference?: unknown; amount?: unknown }[]
  if (!items.length) return false
  for (const item of items) {
    if (typeof item?.reference !== "string" || typeof item.amount !== "number") return false
    const payout = await prisma.payout.findUnique({
      where: { reference: item.reference },
      select: { status: true, amount_kes: true },
    })
    if (payout?.status !== "processing" || toSubunit(Number(payout.amount_kes)) !== item.amount) return false
  }
  return true
}

async function notifyDriver(reference: string, stage: "settled" | "failed") {
  const payout = await prisma.payout.findUnique({ where: { reference }, include: { driverProfile: true } })
  const profile = payout?.driverProfile
  if (!payout || !profile) return
  await notifyPayoutUpdate({
    driverClerkUserId: profile.clerk_user_id,
    amountKes: Number(payout.amount_kes),
    method: profile.payout_method === "bank" ? "bank" : "mpesa",
    reference,
    periodMonth: payout.period_month,
    stage,
  })
  if (stage === "failed") {
    await alertOpsFinance({
      title: `Driver payout failed: ${profile.full_name ?? `driver #${profile.id}`}, KES ${Number(payout.amount_kes).toLocaleString("en-KE")}`,
      body: payout.failure_reason ?? "Paystack reported the transfer failed or reversed.",
    })
  }
}

/** transfer.* webhooks. Notices fire only when our row's status actually changed. */
export async function handleTransferEvent(
  event: string,
  data: { reference?: string; transfer_code?: string; fee_charged?: number; reason?: string },
): Promise<void> {
  const reference = data.reference
  if (!reference?.startsWith("adm-payout-")) return
  if (event === "transfer.success") {
    const { count } = await prisma.payout.updateMany({
      where: { reference, status: { in: ["processing", "failed"] } },
      data: {
        status: "settled",
        paid_at: new Date(),
        fee_kes: data.fee_charged != null ? fromSubunit(data.fee_charged) : null,
        ...(data.transfer_code ? { transfer_code: data.transfer_code } : {}),
        failure_reason: null,
      },
    })
    if (count) await notifyDriver(reference, "settled")
    return
  }
  if (event === "transfer.failed" || event === "transfer.reversed") {
    const status = event === "transfer.failed" ? "failed" : "reversed"
    const { count } = await prisma.payout.updateMany({
      where: { reference, status: { in: status === "failed" ? ["processing"] : ["processing", "settled"] } },
      data: { status, failure_reason: (data.reason ?? `Paystack: ${event}`).slice(0, 500) },
    })
    if (count) await notifyDriver(reference, "failed")
  }
}

/**
 * Resend keeps an idempotency key for 24 hours (resend.com/docs/dashboard/emails/idempotency-keys). Later than that, an
 * email that did go out but was recorded as failed would go out twice. The first try comes after `paid_at`.
 */
const RESEND_KEY_MS = (24 * 60 - 10) * 60_000

/** Nightly: a payout email that failed goes again, while it can't be sent twice. One that was sent, or has failed three times, does not. */
export async function resendPayoutEmails(): Promise<{ checked: number }> {
  const payouts = await prisma.payout.findMany({
    where: {
      status: "settled",
      provider: "paystack",
      is_demo: false,
      reference: { not: null },
      driverProfile: { isNot: null },
      paid_at: { gt: new Date(Date.now() - RESEND_KEY_MS) },
    },
    include: { driverProfile: { select: { clerk_user_id: true } } },
    // The one that runs out of time first goes first.
    orderBy: { paid_at: "asc" },
    take: 500,
  })
  for (const p of payouts) {
    if (p.paid_at!.getTime() <= Date.now() - RESEND_KEY_MS) continue
    await emailPayout({ driverClerkUserId: p.driverProfile!.clerk_user_id, amountKes: Number(p.amount_kes), reference: p.reference!, periodMonth: p.period_month })
  }
  return { checked: payouts.length }
}

/** Final transfer statuses Paystack sends no webhook for: our approval URL was slow, or said no, or nobody finished it. */
const NEVER_SENT: ReadonlySet<string> = new Set(["abandoned", "blocked", "rejected"])

/** Transfers still `processing` after a day are verified directly (spec §8.3 step 5). */
export async function reconcileProcessingTransfers(olderThanHours = 24): Promise<{ checked: number }> {
  const stale = await prisma.payout.findMany({
    where: { status: "processing", reference: { not: null }, updated_at: { lt: new Date(Date.now() - olderThanHours * 3_600_000) } },
    select: { reference: true },
    take: 200,
  })
  for (const { reference } of stale) {
    try {
      const t = await verifyTransfer(reference!)
      if (t.status === "success") {
        await handleTransferEvent("transfer.success", { reference: reference!, fee_charged: t.fee_charged ?? undefined })
      } else if (t.status === "failed" || t.status === "reversed") {
        await handleTransferEvent(`transfer.${t.status}`, { reference: reference!, reason: t.reason ?? undefined })
      } else if (NEVER_SENT.has(t.status)) {
        await handleTransferEvent("transfer.failed", {
          reference: reference!,
          reason: `Paystack never sent this transfer (${t.status})${t.reason ? `: ${t.reason}` : ""}`,
        })
      }
    } catch (error) {
      if (error instanceof PaystackError && error.status === 404) {
        await handleTransferEvent("transfer.failed", { reference: reference!, reason: "Paystack has no record of this transfer" })
      } else {
        console.error(`[payouts] verify ${reference} failed:`, error)
      }
    }
  }
  return { checked: stale.length }
}
