import type { Prisma } from "@prisma/client"

import { nairobiDay, toDayIso } from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"

const DAY_MS = 86_400_000
const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * DAY_MS).toISOString().slice(0, 10)
const daysBetweenInclusive = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS) + 1

/** Nairobi calendar day before `today`. */
export const nairobiYesterday = (today: Date = new Date()) => addDays(nairobiDay(today), -1)

/**
 * Straight-line spend (spec §5.4): the budget not charged yet ÷ the flight days not charged yet,
 * cents-rounded, the last flight day taking the remainder. Counting what was already charged is what
 * keeps a campaign moved to new dates mid-flight inside its budget. Only days from the approval day to
 * yesterday are written, so days before approval are never charged and their
 * share becomes credit when the flight ends.
 * ponytail: straight-line spend; switch to plays_delivered × rate once telemetry is real.
 */
export function dailySpendRows(
  c: { id: number; budgetKes: number; startsOn: string; endsOn: string; approvedOn: string },
  existing: Set<string>,
  yesterday: string,
  /** Everything this campaign has been charged so far, on any day. */
  spentKes = 0,
): { reference: string; day: string; amountKes: number }[] {
  const flightDays = daysBetweenInclusive(c.startsOn, c.endsOn)
  if (flightDays < 1) return []
  const leftCents = Math.round((c.budgetKes - spentKes) * 100)
  let daysLeft = 0
  for (let day = c.startsOn; day <= c.endsOn; day = addDays(day, 1)) {
    if (!existing.has(`spend-c${c.id}-${day}`)) daysLeft += 1
  }
  if (leftCents <= 0 || daysLeft === 0) return []
  const perDayCents = Math.round(leftCents / daysLeft)
  const lastDayCents = leftCents - perDayCents * (daysLeft - 1)

  const first = c.approvedOn > c.startsOn ? c.approvedOn : c.startsOn
  const last = c.endsOn < yesterday ? c.endsOn : yesterday
  const rows: { reference: string; day: string; amountKes: number }[] = []
  for (let day = first; day <= last; day = addDays(day, 1)) {
    const reference = `spend-c${c.id}-${day}`
    if (existing.has(reference)) continue
    rows.push({ reference, day, amountKes: (day === c.endsOn ? lastDayCents : perDayCents) / 100 })
  }
  return rows
}

type Db = Prisma.TransactionClient | typeof prisma

/** The rows still to write for every approved, funded campaign (`where` narrows them). */
async function pendingSpend(db: Db, today: Date, where: Prisma.CampaignWhereInput) {
  const yesterday = nairobiYesterday(today)
  const campaigns = await db.campaign.findMany({
    where: {
      status: "approved",
      funded_at: { not: null },
      budget_kes: { not: null },
      starts_on: { not: null, lte: new Date(yesterday) },
      ends_on: { not: null },
      org_id: { not: null },
      AND: where,
    },
    select: { id: true, name: true, org_id: true, budget_kes: true, starts_on: true, ends_on: true, reviewed_at: true },
  })
  const charged = new Map<number, { reference: string | null; amount_kes: Prisma.Decimal }[]>()
  if (campaigns.length > 0) {
    const rows = await db.walletTransaction.findMany({
      where: { campaign_id: { in: campaigns.map((c) => c.id) }, kind: "spend" },
      select: { campaign_id: true, reference: true, amount_kes: true },
    })
    for (const r of rows) charged.set(r.campaign_id!, [...(charged.get(r.campaign_id!) ?? []), r])
  }
  return campaigns.map((c) => {
    const existing = charged.get(c.id) ?? []
    const startsOn = toDayIso(c.starts_on!)
    const rows = dailySpendRows(
      {
        id: c.id,
        budgetKes: Number(c.budget_kes),
        startsOn,
        endsOn: toDayIso(c.ends_on!),
        approvedOn: c.reviewed_at ? nairobiDay(c.reviewed_at) : startsOn,
      },
      new Set(existing.flatMap((r) => r.reference ?? [])),
      yesterday,
      -existing.reduce((sum, r) => sum + Number(r.amount_kes), 0),
    )
    return { campaign: c, rows }
  })
}

/**
 * What finished flights still owe: their hold ends at midnight, but the last day is only charged by the
 * nightly run (later still if it was missed). Until then that money must not look free.
 */
export async function unwrittenSpendKes(db: Db, orgId: number, today: Date = new Date()): Promise<number> {
  const pending = await pendingSpend(db, today, { org_id: orgId, ends_on: { lt: new Date(nairobiDay(today)) } })
  return pending.reduce((sum, p) => sum + p.rows.reduce((s, r) => s + r.amountKes, 0), 0)
}

/** One `spend` row per approved, funded campaign per elapsed flight day. Idempotent. */
export async function writeDailySpend(today: Date = new Date()): Promise<{ rows: number }> {
  let written = 0
  for (const { campaign: c, rows } of await pendingSpend(prisma, today, {})) {
    if (!rows.length) continue
    const { count } = await prisma.walletTransaction.createMany({
      data: rows.map((r) => ({
        org_id: c.org_id,
        campaign_id: c.id,
        kind: "spend",
        spend_category: "screen_time",
        amount_kes: -r.amountKes,
        provider: "paystack",
        reference: r.reference,
        description: `Screen time: ${c.name}, ${r.day}`,
        // Noon Nairobi (09:00 UTC) sits squarely inside the Nairobi day.
        occurred_at: new Date(`${r.day}T09:00:00Z`),
      })),
      skipDuplicates: true,
    })
    written += count
  }
  return { rows: written }
}
