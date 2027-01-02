import { DAYPARTS, DAYPART_HOURS, DAYPART_LABELS, nairobiDay, type Daypart } from "./analytics"
import { CAMPAIGN_MARKETS, splitCampaignList, type CampaignMarket } from "./enums"
import {
  BASE_PRICE_PER_PLAY_KES,
  bikeSidesOptions,
  calculateBikeSimulatorPrice,
  flightDaysBetween,
  getSlotMultiplier,
  marketZoneIds,
  zoneForMarket,
  zoneTiers,
} from "./pricing"

/*
 * Selling taxi-top space. Screens move, so space belongs to an area and a time of day, not to a
 * screen: any screen that is in Westlands in the morning plays the Westlands morning loop.
 *
 * Space is counted in units. One unit is one 15-second slot played once. The booking preview and the
 * API's real booking both run `allocatePlays`, so they can't disagree.
 */

export const LOOP_SECONDS = 120
export const LOOP_SLOT_SECONDS = 15
/** 8 slots in the loop; the spare one is kept for make-goods. */
export const SELLABLE_SLOTS = LOOP_SECONDS / LOOP_SLOT_SECONDS - 1
export const LOOPS_PER_HOUR = 3600 / LOOP_SECONDS
/** Used when a campaign has no ad length saved (older app builds don't send one). */
export const DEFAULT_SLOT_SECONDS = 15
/** The longest flight that can be booked in one go. */
export const MAX_FLIGHT_DAYS = 366
/** Only shares plays out between areas whose hours ops hasn't entered. Never shown and never a limit. */
const NOMINAL_UNITS = 1

/** How many 15-second slots one play of this ad takes. A 10-second ad still fills a whole slot. */
export function slotUnits(slotSeconds: number): number {
  return Math.ceil(slotSeconds / LOOP_SLOT_SECONDS)
}

/** Units for sale in an area for one period, from the hours all screens together spend there. */
export function capacityUnits(screenHours: number): number {
  return Math.floor(screenHours * LOOPS_PER_HOUR) * SELLABLE_SLOTS
}

/** Price of one play in one area. Every area bills at its own rate. */
export function pricePerPlayKes(market: string, slotSeconds: number): number {
  const zoneId = marketZoneIds[market as CampaignMarket]
  const zone = zoneTiers.find((z) => z.id === zoneId) ?? zoneTiers[0]!
  return BASE_PRICE_PER_PLAY_KES * getSlotMultiplier(slotSeconds) * zone.multiplier
}

/** The campaign's areas that space is sold in. Unknown names are left out. */
export function bookableMarkets(market: string | null | undefined): CampaignMarket[] {
  const names = new Set(splitCampaignList(market))
  return CAMPAIGN_MARKETS.filter((m) => names.has(m))
}

/** The campaign's times of day. None saved means all of them. */
export function campaignDayparts(dayparts: string | null | undefined): Daypart[] {
  const names = new Set(splitCampaignList(dayparts))
  const picked = DAYPARTS.filter((d) => names.has(d))
  return picked.length > 0 ? picked : [...DAYPARTS]
}

/** Every day from `from` to `to`, inclusive, as YYYY-MM-DD. */
export function daysInRange(from: string, to: string): string[] {
  const count = flightDaysBetween(from, to)
  const start = Date.parse(`${from}T00:00:00Z`)
  return Array.from({ length: count }, (_, i) => new Date(start + i * 86_400_000).toISOString().slice(0, 10))
}

/** This time of day is already over on `day`, so nothing can be sold in it. Night ends the next morning. */
export function daypartOver(day: string, daypart: Daypart, now: Date = new Date()): boolean {
  const today = nairobiDay(now)
  if (day !== today) return day < today
  const { from, to } = DAYPART_HOURS[daypart]
  return to > from && new Date(now.getTime() + 3 * 3_600_000).getUTCHours() >= to
}

/**
 * How much of a campaign's budget is left to book. What it has already been charged is gone. With
 * `share`, so is the part belonging to flight days that passed without being charged (it was paused
 * for changes): that comes back as credit, the same rule as the nightly spend.
 */
export function budgetLeftToBookKes(c: {
  budgetKes: number
  spentKes: number
  /** The days it was charged for. */
  spentDays: readonly string[]
  startsOn: string
  endsOn: string
  today: string
  share: boolean
}): number {
  const left = Math.max(0, c.budgetKes - c.spentKes)
  if (!c.share) return left
  const from = c.startsOn > c.today ? c.startsOn : c.today
  const uncharged = flightDaysBetween(c.startsOn, c.endsOn) - c.spentDays.filter((d) => d >= c.startsOn && d <= c.endsOn).length
  return (left * flightDaysBetween(from, c.endsOn)) / Math.max(1, uncharged)
}

export type SlotCell = {
  market: string
  /** YYYY-MM-DD */
  day: string
  daypart: Daypart
  /** Units still free. Null means ops hasn't entered hours for this area, so nothing limits it yet. */
  freeUnits: number | null
}

export type SlotAllocation = SlotCell & { plays: number; units: number }

export type AllocationResult =
  | { ok: true; bookings: SlotAllocation[]; plays: number; costKes: number }
  | {
      ok: false
      /** no_space: the budget buys more than is free. too_small: it doesn't buy one play. */
      reason: "no_space" | "too_small"
      /** The largest whole-shilling budget that fits what's free. */
      maxBudgetKes: number
    }

const EPSILON = 1e-6

/**
 * Spreads a budget over the cells in proportion to what is free in each, so a full cell gets nothing
 * and no cell goes over. Never costs more than the budget.
 */
export function allocatePlays(input: { cells: SlotCell[]; budgetKes: number; slotSeconds: number }): AllocationResult {
  const { cells, budgetKes, slotSeconds } = input
  const unitsPerPlay = slotUnits(slotSeconds)
  const rows = cells.map((cell) => ({
    cell,
    price: pricePerPlayKes(cell.market, slotSeconds),
    free: cell.freeUnits == null ? null : Math.max(0, Math.floor(cell.freeUnits / unitsPerPlay)),
  }))
  const limited = rows.filter((r) => r.free != null)
  const open = rows.filter((r) => r.free == null)
  const limitedCost = limited.reduce((sum, r) => sum + r.free! * r.price, 0)

  let exact: { row: (typeof rows)[number]; plays: number }[]
  if (open.length === 0) {
    if (budgetKes > limitedCost + EPSILON) {
      return { ok: false, reason: "no_space", maxBudgetKes: Math.floor(limitedCost) }
    }
    const share = limitedCost > 0 ? budgetKes / limitedCost : 0
    exact = limited.map((row) => ({ row, plays: row.free! * share }))
  } else {
    // Areas without hours yet share evenly with the rest: an even split first, and whatever a
    // limited cell can't take moves to the open ones.
    const evenPlays = budgetKes / rows.reduce((sum, r) => sum + r.price * NOMINAL_UNITS, 0)
    const taken = limited.map((row) => ({ row, plays: Math.min(row.free!, evenPlays) }))
    const left = budgetKes - taken.reduce((sum, t) => sum + t.plays * t.row.price, 0)
    const openPlays = left / open.reduce((sum, r) => sum + r.price, 0)
    exact = [...taken, ...open.map((row) => ({ row, plays: openPlays }))]
  }

  // Whole plays: round down, then hand the change out, largest remainder first.
  const whole = exact.map(({ row, plays }) => {
    const floor = Math.floor(plays + EPSILON)
    return { row, plays: floor, rest: plays - floor }
  })
  let left = budgetKes - whole.reduce((sum, w) => sum + w.plays * w.row.price, 0)
  // Equal remainders are common (a small budget leaves every cell the same one). Cells run day by
  // day, so golden-ratio steps through them hand the change out over the whole flight, not its start.
  const order = whole
    .map((w, i) => ({ w, rest: Math.round(w.rest * 1e6), tie: (i * 0.6180339887498949) % 1 }))
    .sort((a, b) => b.rest - a.rest || a.tie - b.tie)
  for (const { w } of order) {
    if (w.row.price <= left + EPSILON && (w.row.free == null || w.plays < w.row.free)) {
      w.plays += 1
      left -= w.row.price
    }
  }

  const bookings = whole
    .filter((w) => w.plays > 0)
    .map((w) => ({ ...w.row.cell, plays: w.plays, units: w.plays * unitsPerPlay }))
  if (bookings.length === 0) {
    return { ok: false, reason: "too_small", maxBudgetKes: Math.floor(limitedCost) }
  }
  return {
    ok: true,
    bookings,
    plays: bookings.reduce((sum, b) => sum + b.plays, 0),
    costKes: Math.round((budgetKes - left) * 100) / 100,
  }
}

/**
 * What a campaign's budget leaves for plays. A bike side is rented by the day, so a "both" campaign
 * pays for its bikes first. No bike count saved (older app builds) leaves the whole budget for plays:
 * that can reserve too much space, never too little.
 */
export function playsBudgetKes(c: {
  format: string
  market: string | null
  budgetKes: number
  bikes: number | null
  bikeSides: number | null
  days: number
}): number {
  if (c.format === "delivery_bike") return 0
  if (c.format !== "both" || !c.bikes) return c.budgetKes
  return Math.max(0, c.budgetKes - bikesCostKes({ market: c.market, bikes: c.bikes, sides: c.bikeSides ?? 1, days: c.days }))
}

export function bikesCostKes(c: { market: string | null; bikes: number; sides: number; days: number }): number {
  return calculateBikeSimulatorPrice({
    bikes: c.bikes,
    sides: c.sides,
    zoneMultiplier: zoneForMarket(c.market).multiplier,
    days: c.days,
  }).total
}

/** The budget doesn't cover the bikes. A shilling of slack, because a part-run budget is a fraction. */
export const bikesShort = (budgetKes: number, bikesKes: number) => budgetKes + 1 < bikesKes

export type BookingPreview = {
  /** Days still to run, from today or the start date. */
  days: number
  /** What the bikes take out of the budget; 0 for taxi tops alone. */
  bikesKes: number
  plays: number
  areas: { market: CampaignMarket; plays: number; pricePerPlay: number }[]
  /** Why the budget can't be booked as it stands. */
  refusal: { reason: "no_space" | "too_small" | "too_long"; maxBudgetKes: number } | null
}

/**
 * What a budget buys, for the booking screens. The same sums as the real booking, run on the last
 * availability we loaded; without any (`cells` undefined) the space counts as not limited.
 * Null until there are areas, dates still to run and a budget.
 */
export function previewBooking(c: {
  format: string
  market: string | null
  dayparts: string | null
  slotSeconds: number
  budgetKes: number
  bikes: number | null
  bikeSides: number | null
  /** The first day still to run. */
  from: string
  to: string
  cells: SlotCell[] | undefined
}): BookingPreview | null {
  const markets = bookableMarkets(c.market)
  const days = flightDaysBetween(c.from, c.to)
  if (markets.length === 0 || days === 0) return null
  if (days > MAX_FLIGHT_DAYS) {
    return { days, bikesKes: 0, plays: 0, areas: [], refusal: { reason: "too_long", maxBudgetKes: 0 } }
  }
  if (!(c.budgetKes > 0)) return null

  const playsKes = playsBudgetKes({ ...c, days })
  const bikesKes =
    c.format !== "taxi_top" && c.bikes
      ? bikesCostKes({ market: c.market, bikes: c.bikes, sides: c.bikeSides ?? 1, days })
      : 0
  if (c.format === "delivery_bike") {
    const refusal = bikesShort(c.budgetKes, bikesKes) ? { reason: "too_small" as const, maxBudgetKes: 0 } : null
    return { days, bikesKes, plays: 0, areas: [], refusal }
  }

  const dayparts = campaignDayparts(c.dayparts)
  const known = new Map(c.cells?.map((cell) => [`${cell.market}|${cell.day}|${cell.daypart}`, cell.freeUnits]))
  const cells = daysInRange(c.from, c.to).flatMap((day) =>
    markets.flatMap((market) =>
      dayparts.map((daypart) => ({ market, day, daypart, freeUnits: known.get(`${market}|${day}|${daypart}`) ?? null })),
    ),
  )
  const result = allocatePlays({ cells, budgetKes: playsKes, slotSeconds: c.slotSeconds })
  const plays = new Map<string, number>()
  if (result.ok) for (const b of result.bookings) plays.set(b.market, (plays.get(b.market) ?? 0) + b.plays)
  return {
    days,
    bikesKes,
    plays: result.ok ? result.plays : 0,
    areas: markets.map((market) => ({
      market,
      plays: plays.get(market) ?? 0,
      pricePerPlay: pricePerPlayKes(market, c.slotSeconds),
    })),
    refusal: result.ok ? null : { reason: result.reason, maxBudgetKes: Math.floor(result.maxBudgetKes + bikesKes) },
  }
}

/** The booking as label and value, for the campaign detail pages. Empty for a campaign with none saved. */
export function bookingRows(c: {
  format: string
  status: string
  funded_at?: string | null
  slot_seconds: number | null
  dayparts: string | null
  bikes: number | null
  bike_sides: number | null
  plays_booked: number | null
}): [string, string][] {
  const rows: [string, string][] = []
  if (c.format !== "delivery_bike") {
    // Plays on a draft or a rejected campaign are an old hold, not a booking.
    if (c.plays_booked && (c.status === "approved" || c.funded_at)) {
      rows.push(["Plays booked", c.plays_booked.toLocaleString("en-KE")])
    }
    if (c.dayparts) rows.push(["Times of day", campaignDayparts(c.dayparts).map((d) => DAYPART_LABELS[d]).join(", ")])
    if (c.slot_seconds) rows.push(["Ad length", `${c.slot_seconds} seconds`])
  }
  if (c.format !== "taxi_top" && c.bikes) {
    rows.push(["Bikes", `${c.bikes}, ${bikeSidesOptions.find((o) => o.sides === (c.bike_sides ?? 1))?.label ?? "1 side"} each`])
  }
  return rows
}

export type SpaceState = "unknown" | "open" | "some_days_full" | "full"

/** How much of the flight still has room for this ad in one area and time of day. */
export function spaceState(cells: SlotCell[] | undefined, market: string, daypart: string, slotSeconds: number): SpaceState {
  const mine = cells?.filter((c) => c.market === market && c.daypart === daypart && c.freeUnits != null) ?? []
  if (mine.length === 0) return "unknown"
  const full = mine.filter((c) => c.freeUnits! < slotUnits(slotSeconds)).length
  return full === 0 ? "open" : full === mine.length ? "full" : "some_days_full"
}

// ---------------------------------------------------------------------------
// Wire shapes
// ---------------------------------------------------------------------------

/** GET /v1/customer/slots. Counts only: never who holds the space. */
export type SlotAvailabilityDto = {
  cells: SlotCell[]
  /** What the campaign asked about has been charged so far, and for which days. An older API leaves it out. */
  spent?: { kes: number; days: string[] }
}

/** Hours all screens together spend in an area in one period of a typical day. */
export type AreaCapacityDto = { market: CampaignMarket; daypart: Daypart; screen_hours: number | null }

export const areaCapacityKey = (c: { market: string; daypart: string }) => `${c.market}|${c.daypart}`

/**
 * The cells whose typed hours differ from what's saved. `edits` is keyed by `areaCapacityKey`. Empty means
 * no limit, 0 means nothing for sale, and anything that isn't 0 to 4,000 comes back as `invalid`.
 */
export function changedScreenHours(
  cells: AreaCapacityDto[],
  edits: Record<string, string>,
): { changed: AreaCapacityDto[]; invalid: AreaCapacityDto | null } {
  const changed: AreaCapacityDto[] = []
  for (const cell of cells) {
    const text = edits[areaCapacityKey(cell)]
    if (text === undefined) continue
    const hours = text.trim() === "" ? null : Number(text)
    if (hours != null && !(hours >= 0 && hours <= 4000)) return { changed: [], invalid: cell }
    if (hours !== cell.screen_hours) changed.push({ ...cell, screen_hours: hours })
  }
  return { changed, invalid: null }
}

export type AreaFillCell = {
  market: CampaignMarket
  day: string
  daypart: Daypart
  /** Null: ops hasn't entered hours. */
  capacityUnits: number | null
  usedUnits: number
  holders: { campaignId: number; campaignName: string; orgName: string | null; plays: number; units: number; held: boolean }[]
}

/** Sold share of the day in one area. Null when ops hasn't entered hours for any period. */
export function dayFill(cells: AreaFillCell[]) {
  const limited = cells.filter((c) => c.capacityUnits != null)
  const used = cells.reduce((sum, c) => sum + c.usedUnits, 0)
  if (limited.length === 0) return { used, share: null, oversold: false }
  const capacity = limited.reduce((sum, c) => sum + c.capacityUnits!, 0)
  const usedLimited = limited.reduce((sum, c) => sum + c.usedUnits, 0)
  return {
    used,
    share: capacity > 0 ? usedLimited / capacity : usedLimited > 0 ? 1 : 0,
    oversold: limited.some((c) => c.usedUnits > c.capacityUnits!),
  }
}

export type OpsCalendarCampaign = {
  id: number
  name: string
  org_name: string | null
  market: string | null
  format: string
  status: string
  starts_on: string
  ends_on: string
  /** Plays booked across the whole flight; 0 when the campaign has no slots yet. */
  plays: number
}

/** GET /v1/ops/campaign-calendar?from&to */
export type OpsCampaignCalendarDto = {
  from: string
  to: string
  campaigns: OpsCalendarCampaign[]
  /** Approved taxi-top campaigns still to finish with no space booked, whatever the range asked for. */
  unbooked: OpsCalendarCampaign[]
  fill: AreaFillCell[]
}
