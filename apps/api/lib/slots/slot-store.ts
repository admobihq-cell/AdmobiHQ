import { Prisma, type Campaign } from "@prisma/client"

import {
  MAX_FLIGHT_DAYS,
  DEFAULT_SLOT_SECONDS,
  allocatePlays,
  bikesCostKes,
  bikesShort,
  bookableMarkets,
  campaignDayparts,
  capacityUnits,
  daysInRange,
  nairobiDay,
  playsBudgetKes,
  toDayIso,
  type AllocationResult,
  type Daypart,
  type SlotCell,
} from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"

type Tx = Prisma.TransactionClient

/** How long an open checkout keeps its space. Matches the checkout reuse window in start-checkout.ts. */
export const HOLD_MS = 30 * 60_000

/**
 * Which campaigns' bookings take up space (`c` = campaigns). Derived, like a money hold in
 * lib/payments/funding.ts: rejecting, withdrawing or letting a checkout lapse frees the space with
 * nothing to clean up.
 */
export const ACTIVE_BOOKING_SQL = Prisma.sql`(
  c.status = 'approved'
  OR (c.status IN ('submitted', 'changes_requested') AND c.funded_at IS NOT NULL)
  OR c.slots_held_until > (now() AT TIME ZONE 'UTC')
)`

type SlotCampaign = Pick<
  Campaign,
  "id" | "format" | "market" | "dayparts" | "slot_seconds" | "bikes" | "bike_sides" | "budget_kes" | "starts_on" | "ends_on"
>

/** Free space per area, day and period, leaving out `exceptCampaignId`'s own bookings. */
export async function loadCells(
  tx: Tx,
  input: {
    markets: readonly string[]
    dayparts: readonly Daypart[]
    from: string
    to: string
    exceptCampaignId?: number
    /** Lock the areas' capacity rows, so two buyers can't both see the last space. */
    lock?: boolean
  },
): Promise<SlotCell[]> {
  const { markets, dayparts, from, to, exceptCampaignId = 0, lock = false } = input
  if (markets.length === 0) return []
  // One statement in a fixed order: two bookings that share areas can't deadlock.
  const capacity = await tx.$queryRaw<{ market: string; daypart: string; screen_hours: number }[]>`
    SELECT market, daypart, screen_hours::float8 AS screen_hours FROM area_capacity
    WHERE market = ANY(${[...markets]}) AND daypart = ANY(${[...dayparts]})
    ORDER BY market, daypart ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`
  // Read after the lock is held, so it sees whatever the previous holder committed.
  const used = await tx.$queryRaw<{ market: string; day: string; daypart: string; units: number }[]>`
    SELECT b.market, b.day::text AS day, b.daypart, SUM(b.units)::int AS units
    FROM slot_bookings b JOIN campaigns c ON c.id = b.campaign_id
    WHERE b.day BETWEEN ${from}::date AND ${to}::date
      AND b.market = ANY(${[...markets]}) AND b.daypart = ANY(${[...dayparts]})
      AND b.campaign_id <> ${exceptCampaignId} AND ${ACTIVE_BOOKING_SQL}
    GROUP BY 1, 2, 3`

  const hours = new Map(capacity.map((r) => [`${r.market}|${r.daypart}`, Number(r.screen_hours)]))
  const taken = new Map(used.map((r) => [`${r.market}|${r.day}|${r.daypart}`, Number(r.units)]))
  return daysInRange(from, to).flatMap((day) =>
    markets.flatMap((market) =>
      dayparts.map((daypart) => {
        const h = hours.get(`${market}|${daypart}`)
        return {
          market,
          day,
          daypart,
          freeUnits: h == null ? null : Math.max(0, capacityUnits(h) - (taken.get(`${market}|${day}|${daypart}`) ?? 0)),
        }
      }),
    ),
  )
}

export type SlotRefusal = { reason: "no_space" | "too_small" | "too_long"; maxBudgetKes: number }

/**
 * Works out the plays a campaign's budget buys in what's free now. Null when it takes no screen space:
 * a bike-only campaign, or one with no area, dates or budget we can book against.
 */
async function planSlots(
  tx: Tx,
  campaign: SlotCampaign,
  opts: { share?: boolean; overbook?: boolean },
): Promise<AllocationResult | ({ ok: false } & SlotRefusal) | null> {
  const markets = bookableMarkets(campaign.market)
  const bikesOnly = campaign.format === "delivery_bike"
  // Bikes take no space. Older app versions don't say how many, so there is nothing to check.
  if ((bikesOnly && campaign.bikes == null) || markets.length === 0) return null
  if (!campaign.starts_on || !campaign.ends_on || campaign.budget_kes == null) return null

  const start = toDayIso(campaign.starts_on)
  const to = toDayIso(campaign.ends_on)
  const today = nairobiDay(new Date())
  const from = start > today ? start : today
  if (to < from) return null
  const days = daysInRange(from, to).length
  if (days > MAX_FLIGHT_DAYS) return { ok: false, reason: "too_long", maxBudgetKes: 0 }

  // A campaign that already ran for part of its flight has used that part of its budget.
  const budget = Number(campaign.budget_kes) * (opts.share ? days / daysInRange(start, to).length : 1)
  if (bikesOnly) {
    const cost = bikesCostKes({ market: campaign.market, bikes: campaign.bikes!, sides: campaign.bike_sides ?? 1, days })
    return !opts.overbook && bikesShort(budget, cost) ? { ok: false, reason: "too_small", maxBudgetKes: 0 } : null
  }
  const cells = await loadCells(tx, {
    markets,
    dayparts: campaignDayparts(campaign.dayparts),
    from,
    to,
    exceptCampaignId: campaign.id,
    lock: true,
  })
  const plan = allocatePlays({
    cells: opts.overbook ? cells.map((c) => ({ ...c, freeUnits: null })) : cells,
    budgetKes: playsBudgetKes({
      format: campaign.format,
      market: campaign.market,
      budgetKes: budget,
      bikes: campaign.bikes,
      bikeSides: campaign.bike_sides,
      days,
    }),
    slotSeconds: campaign.slot_seconds ?? DEFAULT_SLOT_SECONDS,
  })
  if (plan.ok) return plan
  // The advertiser types a whole budget, so what they can spend includes the bikes.
  const bikes = Number(campaign.budget_kes) - playsBudgetKes({
    format: campaign.format,
    market: campaign.market,
    budgetKes: Number(campaign.budget_kes),
    bikes: campaign.bikes,
    bikeSides: campaign.bike_sides,
    days,
  })
  return { ...plan, maxBudgetKes: Math.floor(plan.maxBudgetKes + bikes) }
}

/**
 * Replaces the campaign's bookings from today on with what its current row asks for. Days already
 * played stay as they are. Returns null when booked (or nothing to book), else why not, having
 * changed nothing. The caller must hold the campaign row (`lockCampaign`).
 *
 * It returns a refusal instead of throwing on purpose: settlePayment runs it in the transaction that
 * records money already received, and a throw would roll that back.
 */
export async function bookSlots(
  tx: Tx,
  campaign: SlotCampaign,
  opts: { heldUntil?: Date; share?: boolean; overbook?: boolean } = {},
): Promise<SlotRefusal | null> {
  const plan = await planSlots(tx, campaign, opts)
  if (plan && !plan.ok) return { reason: plan.reason, maxBudgetKes: plan.maxBudgetKes }

  // From today, not from the new start: the old dates may have been earlier.
  await tx.slotBooking.deleteMany({
    where: { campaign_id: campaign.id, day: { gte: new Date(nairobiDay(new Date())) } },
  })
  const bookings = plan?.bookings ?? []
  if (bookings.length > 0) {
    await tx.slotBooking.createMany({
      data: bookings.map((b) => ({
        campaign_id: campaign.id,
        market: b.market,
        day: new Date(`${b.day}T00:00:00Z`),
        daypart: b.daypart,
        plays: b.plays,
        units: b.units,
      })),
    })
  }
  const total = await tx.slotBooking.aggregate({ where: { campaign_id: campaign.id }, _sum: { plays: true } })
  await tx.campaign.update({
    where: { id: campaign.id },
    data: { plays_booked: total._sum.plays, slots_held_until: opts.heldUntil ?? null },
  })
  return null
}

/** Serialises everything that books or funds one campaign, and returns its current row. */
export async function lockCampaign(tx: Tx, campaignId: number): Promise<Campaign> {
  await tx.$queryRaw`SELECT id FROM campaigns WHERE id = ${campaignId} FOR UPDATE`
  return tx.campaign.findUniqueOrThrow({ where: { id: campaignId } })
}

const TX = { maxWait: 10_000, timeout: 20_000 }

/**
 * Keeps the campaign's space while its checkout is open.
 * ponytail: calling checkout again renews the hold with no cap; add one if someone parks space for free.
 */
export function holdSlots(campaignId: number): Promise<SlotRefusal | null> {
  return prisma.$transaction(
    async (tx) => bookSlots(tx, await lockCampaign(tx, campaignId), { heldUntil: new Date(Date.now() + HOLD_MS) }),
    TX,
  )
}

/** Drops a checkout hold, e.g. when the payment page couldn't be opened. */
export async function releaseHold(campaignId: number): Promise<void> {
  await prisma.campaign.updateMany({ where: { id: campaignId, funded_at: null }, data: { slots_held_until: null } })
}

/** Ops books an approved campaign that has no slots (made before slots existed). It was already
 * agreed, so it is recorded even when that oversells an area; the calendar shows it as oversold. */
export function bookApproved(campaignId: number): Promise<SlotRefusal | "not_approved" | null> {
  return prisma.$transaction(async (tx) => {
    const campaign = await lockCampaign(tx, campaignId)
    if (campaign.status !== "approved") return "not_approved" as const
    return bookSlots(tx, campaign, { share: true, overbook: true })
  }, TX)
}

const kes = (n: number) => `KES ${n.toLocaleString("en-KE")}`

/** What the advertiser reads when their campaign can't be booked. */
export function refusalMessage(refusal: SlotRefusal): string {
  if (refusal.reason === "too_long") return "That flight is too long to book in one go. Keep it to one year or less."
  if (refusal.reason === "too_small") return "This budget is too small for what you picked. Raise it, or book fewer bikes."
  return refusal.maxBudgetKes > 0
    ? `There isn't enough space left for this budget. Up to ${kes(refusal.maxBudgetKes)} fits, or change the areas, times or dates.`
    : "These areas and times are full on your dates. Pick other areas, times or dates."
}
