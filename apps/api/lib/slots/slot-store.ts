import { Prisma, type Campaign } from "@prisma/client"

import {
  DAYPARTS,
  MAX_FLIGHT_DAYS,
  DEFAULT_SLOT_SECONDS,
  allocatePlays,
  bikesCostKes,
  bikesShort,
  bookableMarkets,
  budgetLeftToBookKes,
  campaignDayparts,
  capacityUnits,
  daypartOver,
  daysInRange,
  nairobiDay,
  playsBudgetKes,
  pricePerPlayKes,
  slotUnits,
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
  OR (c.status = 'draft' AND c.ops_hold_until > (now() AT TIME ZONE 'UTC'))
)`

type SlotCampaign = Pick<
  Campaign,
  "id" | "format" | "market" | "dayparts" | "slot_seconds" | "bikes" | "bike_sides" | "budget_kes" | "starts_on" | "ends_on"
> &
  Partial<Pick<Campaign, "status" | "ops_hold_until">>

/** Ops is keeping this unpaid booking's space, so what it holds is its own to pay for. */
const opsHolds = (c: SlotCampaign) => c.status === "draft" && c.ops_hold_until != null && c.ops_hold_until > new Date()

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
          // A time of day that is already over today can't be sold, whatever its hours.
          freeUnits: daypartOver(day, daypart) ? 0 : h == null ? null : Math.max(0, capacityUnits(h) - (taken.get(`${market}|${day}|${daypart}`) ?? 0)),
        }
      }),
    ),
  )
}

/** What a campaign has been charged so far, and for which days. */
export async function campaignSpend(tx: Tx, campaignId: number): Promise<{ kes: number; days: string[] }> {
  const prefix = `spend-c${campaignId}-`
  const rows = await tx.walletTransaction.findMany({
    where: { campaign_id: campaignId, kind: "spend" },
    select: { amount_kes: true, reference: true },
  })
  return {
    kes: -rows.reduce((sum, r) => sum + Number(r.amount_kes), 0),
    days: rows.flatMap((r) => (r.reference?.startsWith(prefix) ? [r.reference.slice(prefix.length)] : [])),
  }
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
  const spent = await campaignSpend(tx, campaign.id)
  const budget = budgetLeftToBookKes({
    budgetKes: Number(campaign.budget_kes),
    spentKes: spent.kes,
    spentDays: spent.days,
    startsOn: start,
    endsOn: to,
    today,
    share: opts.share ?? false,
  })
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
    cells: opts.overbook ? cells.filter((c) => !daypartOver(c.day, c.daypart)).map((c) => ({ ...c, freeUnits: null })) : cells,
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
 * A paid campaign owns the space it booked, even if ops has since lowered the area's hours below what
 * was sold. True when that booking still fits what the campaign asks for now: every play is inside its
 * areas, times and dates at the same ad length, and together they are worth what is left to book.
 * ponytail: 5% slack, because days don't all hold the same number of plays; store the booked budget if
 * that ever refuses an unchanged campaign.
 */
async function ownBookingStillFits(tx: Tx, campaign: SlotCampaign): Promise<boolean> {
  if (!campaign.starts_on || !campaign.ends_on || campaign.budget_kes == null) return false
  const today = nairobiDay(new Date())
  const own = await tx.slotBooking.findMany({ where: { campaign_id: campaign.id, day: { gte: new Date(today) } } })
  if (own.length === 0) return false
  const startsOn = toDayIso(campaign.starts_on)
  const endsOn = toDayIso(campaign.ends_on)
  const seconds = campaign.slot_seconds ?? DEFAULT_SLOT_SECONDS
  const markets = new Set<string>(bookableMarkets(campaign.market))
  const dayparts = new Set<string>(campaignDayparts(campaign.dayparts))
  const inside = own.every((b) => {
    const day = toDayIso(b.day)
    return markets.has(b.market) && dayparts.has(b.daypart) && day >= startsOn && day <= endsOn && b.units === b.plays * slotUnits(seconds)
  })
  if (!inside) return false
  const spent = await campaignSpend(tx, campaign.id)
  const budgetKes = budgetLeftToBookKes({
    budgetKes: Number(campaign.budget_kes), spentKes: spent.kes, spentDays: spent.days, startsOn, endsOn, today, share: true,
  })
  const wanted = playsBudgetKes({
    format: campaign.format,
    market: campaign.market,
    budgetKes,
    bikes: campaign.bikes,
    bikeSides: campaign.bike_sides,
    days: daysInRange(startsOn > today ? startsOn : today, endsOn).length,
  })
  const worth = own.reduce((sum, b) => sum + b.plays * pricePerPlayKes(b.market, seconds), 0)
  const onePlay = Math.max(...[...markets].map((m) => pricePerPlayKes(m, seconds)))
  return worth + onePlay >= wanted * 0.95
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
  if (plan && !plan.ok) {
    if (plan.reason === "no_space" && (opts.share || opsHolds(campaign)) && (await ownBookingStillFits(tx, campaign))) return null
    return { reason: plan.reason, maxBudgetKes: plan.maxBudgetKes }
  }

  // From today, not from the new start: the old dates may have been earlier. Times of day that are
  // over today have played, so they stay too.
  const today = nairobiDay(new Date())
  await tx.slotBooking.deleteMany({
    where: {
      campaign_id: campaign.id,
      day: { gte: new Date(today) },
      NOT: { day: new Date(today), daypart: { in: DAYPARTS.filter((d) => daypartOver(today, d)) } },
    },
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

/** Ops books an approved campaign that has no slots (made before slots existed). It uses free space
 * when there is enough. It was already agreed, so otherwise it is recorded even though that oversells
 * an area; the calendar shows it as oversold. */
export function bookApproved(campaignId: number): Promise<SlotRefusal | "not_approved" | "already_booked" | null> {
  return prisma.$transaction(async (tx) => {
    const campaign = await lockCampaign(tx, campaignId)
    if (campaign.status !== "approved") return "not_approved" as const
    const booked = await tx.slotBooking.count({
      where: { campaign_id: campaignId, day: { gte: new Date(nairobiDay(new Date())) } },
    })
    if (booked > 0) return "already_booked" as const
    // Every refusal leaves things as they were, so trying the honest booking first is safe.
    return (await bookSlots(tx, campaign, { share: true })) ? bookSlots(tx, campaign, { share: true, overbook: true }) : null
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
