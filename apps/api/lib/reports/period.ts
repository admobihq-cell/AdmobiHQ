import { Prisma } from "@prisma/client"

import { nairobiDay, toDayIso } from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"

const DAY_MS = 86_400_000

export const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * DAY_MS).toISOString().slice(0, 10)
/** Whole days from one YYYY-MM-DD to another. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS)
/** For a `@db.Date` column: these hold days, so never compare them with a moment. */
export const dayDate = (day: string) => new Date(`${day}T00:00:00Z`)

/** "January 2027" */
export const monthName = (month: string) =>
  new Intl.DateTimeFormat("en-KE", { month: "long", year: "numeric", timeZone: "UTC" }).format(dayDate(`${month}-01`))

/** Seeded sample campaigns (scripts/seed-demo-data.ts). Written out because `not` alone also drops rows without notes. */
export const NOT_SAMPLE = { OR: [{ notes: null }, { notes: { not: "[demo-seed]" } }] } satisfies Prisma.CampaignWhereInput

/** The first day a campaign could run: its start, or the day it was approved if that came later. */
export const firstRunDay = (c: { starts_on: Date | null; reviewed_at: Date | null }) => {
  const start = toDayIso(c.starts_on!)
  const approved = c.reviewed_at ? nairobiDay(c.reviewed_at) : start
  return approved > start ? approved : start
}

/** Approved campaigns that ran on any day from `start` to `end`, sample data left out. */
export async function campaignsThatRan(orgIds: number[] | null, start: string, end: string) {
  const rows = await prisma.campaign.findMany({
    where: {
      AND: NOT_SAMPLE,
      status: "approved",
      org_id: orgIds ? { in: orgIds } : { not: null },
      org: { deleted_at: null },
      starts_on: { lte: dayDate(end) },
      ends_on: { gte: dayDate(start) },
    },
    orderBy: [{ starts_on: "asc" }, { id: "asc" }],
    select: { id: true, org_id: true, name: true, starts_on: true, ends_on: true, reviewed_at: true },
  })
  // One approved after its last day never ran.
  return rows.flatMap((c) =>
    firstRunDay(c) <= end && firstRunDay(c) <= toDayIso(c.ends_on!)
      ? { id: c.id, orgId: c.org_id!, name: c.name, startsOn: toDayIso(c.starts_on!), endsOn: toDayIso(c.ends_on!) }
      : [],
  )
}

/** Plays booked on the days from `start` to `end`. A campaign with no slot bookings (bikes) is left out. */
export async function playsBookedBetween(campaignIds: number[], start: string, end: string): Promise<Map<number, number>> {
  const rows = await prisma.slotBooking.groupBy({
    by: ["campaign_id"],
    where: { campaign_id: { in: campaignIds }, day: { gte: dayDate(start), lte: dayDate(end) } },
    _sum: { plays: true },
  })
  return new Map(rows.flatMap((row) => (row._sum.plays === null ? [] : [[row.campaign_id, row._sum.plays] as const])))
}

/**
 * Whether the nightly finance job has charged everything up to the day before `day`. It backfills missed nights, so
 * one finished run since then is enough. A run that died has no summary.
 */
export async function spendWrittenBefore(day: string): Promise<boolean> {
  const run = await prisma.jobRun.findFirst({
    where: { job: "finance_daily", started_at: { gte: new Date(`${day}T00:00:00+03:00`) }, finished_at: { not: null }, summary: { not: Prisma.AnyNull } },
    select: { id: true },
  })
  return run !== null
}

/** Organizations with seeded sample rows in their ledger. Their totals aren't real, so they get no reports. */
export async function sampleLedgerOrgs(orgIds: number[]): Promise<Set<number>> {
  const rows = await prisma.walletTransaction.findMany({ where: { org_id: { in: orgIds }, is_demo: true }, distinct: ["org_id"], select: { org_id: true } })
  return new Set(rows.map((row) => row.org_id!))
}
