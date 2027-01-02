import type { HolidayGreeting, Prisma } from "@prisma/client"

import {
  customHolidayKey,
  defaultHolidayChannels,
  expectedHolidayDate,
  HOLIDAY_CONFIRM_DAYS,
  HOLIDAY_KEYS,
  holidayConfirmRange,
  holidayNeedsConfirmation,
  HOLIDAYS,
  nairobiDay,
  NOTIFICATION_AUDIENCES,
  sameDayIn,
  sameHolidayName,
  secondHolidayDate,
  toDayIso,
  type HolidayGreetingDto,
  type HolidayKey,
  type HolidayListDto,
  type HolidayStatus,
  type NotificationAudience,
  type OutreachChannel,
} from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"
import { addDays, dayDate, daysBetween } from "@/lib/reports/period"

export const HOLIDAY_FLAG = "holiday_greetings"

/** The last day the list covers, counted from today. */
export const lastPlannedDay = (today: string) => addDays(today, 364)

/** Whether it is one of ours. Any other is a holiday ops added. */
export const isKnown = (key: string): key is HolidayKey => (HOLIDAY_KEYS as readonly string[]).includes(key)

/** The day it is worked out or published for, whatever ops confirmed. A holiday ops added is on the day they chose. */
const expectedDay = (row: Pick<HolidayGreeting, "holiday_key" | "year" | "date">) =>
  (isKnown(row.holiday_key) ? expectedHolidayDate(row.holiday_key, row.year) : null) ?? toDayIso(row.date)

/** Whether it may go out on its date: nobody has to confirm it, or somebody has. */
export const dateIsSure = (row: Pick<HolidayGreeting, "holiday_key" | "date_confirmed_at">) =>
  !holidayNeedsConfirmation(row.holiday_key) || row.date_confirmed_at !== null

/** What next year's greeting takes from this year's. */
const copied = (row: HolidayGreeting) => ({
  enabled: row.enabled,
  channels: row.channels,
  audiences: row.audiences,
  title: row.title,
  body: row.body,
  email_subject: row.email_subject,
  email_body: row.email_body,
  image_url: row.image_url,
  image_alt: row.image_alt,
})

/** The month and day a holiday ops added comes back on. `all` is its rows, the newest year first. */
function dayOfYear(all: Pick<HolidayGreeting, "date">[]): string {
  const monthAndDay = toDayIso(all[0]!.date).slice(5)
  // Only a year without a 29 February moved it to the 28th.
  return monthAndDay === "02-28" && all.some((r) => toDayIso(r.date).endsWith("02-29")) ? "02-29" : monthAndDay
}

/** The holidays ops added that come back, each with its latest row, which decides that, its month and day, and its oldest id. `rows` has the newest year first. */
function yearlyOnes(rows: HolidayGreeting[]): { last: HolidayGreeting; monthAndDay: string; since: number }[] {
  return [...new Set(rows.flatMap((r) => (isKnown(r.holiday_key) ? [] : r.holiday_key)))].flatMap((key) => {
    const all = rows.filter((r) => r.holiday_key === key)
    const last = all[0]!
    return last.repeats_yearly ? { last, monthAndDay: dayOfYear(all), since: Math.min(...all.map((r) => r.id)) } : []
  })
}

/** So close that two with nearly the same name are one holiday. */
const isNear = (a: string, b: string) => Math.abs(daysBetween(a, b)) <= HOLIDAY_CONFIRM_DAYS

/** Whether two days of the year are that close, in a leap year or another, also across New Year. */
const nearEveryYear = (a: string, b: string) =>
  [2027, 2028].some((year) => [year - 1, year, year + 1].some((other) => isNear(sameDayIn(year, a), sameDayIn(other, b))))

/**
 * Adds the holidays of the coming 12 months that aren't in the table yet: ours, and the ones ops added that repeat.
 * Each copies the one from the year before, so what ops changed stays changed. It waits until that one is over, or a
 * late edit would be lost. Of two with nearly the same name within a few days only one is planned, whatever is stored:
 * one that is there already, then ours, then the one ops added first.
 */
export async function planHolidays(today: string): Promise<void> {
  const rows = await prisma.holidayGreeting.findMany({ orderBy: { year: "desc" } })
  const thisYear = Number(today.slice(0, 4))
  const coming = (day: string) => day >= today && day <= lastPlannedDay(today)
  const missing: Prisma.HolidayGreetingCreateManyInput[] = []
  const yearly = yearlyOnes(rows).sort((a, b) => a.since - b.since)
  const meets = (name: string, day: string) => (other: { name: string; day: string }) => isNear(day, other.day) && sameHolidayName(name, other.name)
  const added = rows.filter((r) => !isKnown(r.holiday_key)).map((r) => ({ key: r.holiday_key, name: r.name, day: toDayIso(r.date), skipped: r.status === "skipped", enabled: r.enabled }))
  for (const key of HOLIDAY_KEYS) {
    for (const year of [thisYear, thisYear + 1]) {
      const day = expectedHolidayDate(key, year)
      if (!day || !coming(day) || rows.some((r) => r.holiday_key === key && r.year === year)) continue
      if (added.some((a) => !a.skipped && a.enabled && meets(HOLIDAYS[key].name, day)(a))) continue
      const before = rows.find((r) => r.holiday_key === key && r.year < year)
      if (before && ["planned", "sending"].includes(before.status) && toDayIso(before.date) >= addDays(today, -HOLIDAY_CONFIRM_DAYS)) continue
      const { name, title, body, email, onByDefault } = HOLIDAYS[key]
      missing.push({
        holiday_key: key,
        year,
        name,
        date: dayDate(day),
        ...(before
          ? copied(before)
          : {
              enabled: onByDefault,
              channels: defaultHolidayChannels(key),
              audiences: [...NOTIFICATION_AUDIENCES],
              title,
              body,
              email_subject: email?.subject ?? null,
              email_body: email?.body ?? null,
            }),
      })
    }
  }
  // Also the days just outside the 12 months: the one that comes first may not be the one that wins.
  const years = [thisYear - 1, thisYear, thisYear + 1, thisYear + 2]
  const taken: { key: string; name: string; day: string }[] = [
    // One skipped this year keeps its place if it comes back, or the other would go out instead.
    ...added.filter((a) => !a.skipped || yearly.some((y) => y.last.holiday_key === a.key)),
    ...HOLIDAY_KEYS.filter((key) => yearly.some((y) => sameHolidayName(y.last.name, HOLIDAYS[key].name))).flatMap((key) =>
      years.flatMap((year) => {
        const row = rows.find((r) => r.holiday_key === key && r.year === year)
        const day = row ? toDayIso(row.date) : expectedHolidayDate(key, year)
        return day && (row || day >= today) ? { key, name: HOLIDAYS[key].name, day } : []
      }),
    ),
  ]
  for (const { last, monthAndDay } of yearly) {
    for (const year of years) {
      const day = sameDayIn(year, monthAndDay)
      if (year <= last.year || day < today) continue
      if (taken.some((t) => t.key !== last.holiday_key && meets(last.name, day)(t))) continue
      taken.push({ key: last.holiday_key, name: last.name, day })
      // The year before isn't over until its day has passed, which is also when the next one comes into the 12 months.
      if (coming(day)) missing.push({ holiday_key: last.holiday_key, year, name: last.name, date: dayDate(day), repeats_yearly: true, ...copied(last) })
    }
  }
  if (missing.length > 0) await prisma.holidayGreeting.createMany({ data: missing, skipDuplicates: true })
}

const WITH_SENT = { broadcast: { select: { channels: true } } } satisfies Prisma.HolidayGreetingInclude
export type HolidayRow = Prisma.HolidayGreetingGetPayload<{ include: typeof WITH_SENT }>

const reachesOut = (channels: string[]) => channels.includes("push") || channels.includes("email")

/**
 * Two greetings a day apart or less are one too many, so only one of them goes by phone and email. The other reaches
 * inboxes only, but never if that would leave out someone the first one doesn't go to. Our own holidays come before the
 * ones ops added, then the ones with an email, then what already went, then the earlier. Returns the quiet ones, each
 * with the name of the one that goes instead.
 */
export function inboxOnly(rows: HolidayRow[], today: string): Map<number, string> {
  const quiet = new Map<number, string>()
  const went = (r: HolidayRow) => r.status === "sent" || r.status === "sending"
  const goesBy = (r: HolidayRow) => (went(r) ? (r.broadcast?.channels ?? []) : r.channels)
  const rank = (r: HolidayRow) => [
    isKnown(r.holiday_key) ? 0 : 1,
    goesBy(r).includes("email") ? 0 : 1,
    went(r) ? 0 : 1,
    r.date.getTime(),
    isKnown(r.holiday_key) ? HOLIDAY_KEYS.indexOf(r.holiday_key) : HOLIDAY_KEYS.length,
    r.id,
  ]
  const going = rows
    .filter((r) => reachesOut(goesBy(r)) && (went(r) || (r.status === "planned" && r.enabled && dateIsSure(r) && toDayIso(r.date) >= today)))
    .sort((a, b) => {
      const [x, y] = [rank(a), rank(b)]
      const at = x.findIndex((value, i) => value !== y[i])
      return at === -1 ? 0 : x[at]! - y[at]!
    })
  const full: HolidayRow[] = []
  for (const row of going) {
    const other = full.find((f) => Math.abs(daysBetween(toDayIso(f.date), toDayIso(row.date))) <= 1 && row.audiences.every((a) => f.audiences.includes(a)))
    if (other && !went(row)) quiet.set(row.id, other.name)
    else full.push(row)
  }
  return quiet
}

/** From the last few days, which ops may still want to look at or confirm, to 12 months ahead. Soonest first. */
export function loadHolidays(today: string): Promise<HolidayRow[]> {
  return prisma.holidayGreeting.findMany({
    where: { date: { gte: dayDate(addDays(today, -HOLIDAY_CONFIRM_DAYS)), lte: dayDate(lastPlannedDay(today)) } },
    orderBy: [{ date: "asc" }, { id: "asc" }],
    include: WITH_SENT,
  })
}

/**
 * Why a holiday can't have this name and day: one with nearly the same name is within a few days. Anyone could add
 * Christmas by hand, and everybody would be greeted twice. Next year's day of a yearly one counts before it is planned.
 */
export async function sameHolidayNear(name: string, date: string, exceptId?: number): Promise<string | null> {
  const rows = await prisma.holidayGreeting.findMany({ orderBy: { year: "desc" } })
  const same = rows.find(
    (row) =>
      row.id !== exceptId &&
      row.status !== "skipped" &&
      isNear(toDayIso(row.date), date) &&
      (sameHolidayName(name, row.name) || (isKnown(row.holiday_key) && sameHolidayName(name, HOLIDAYS[row.holiday_key].name))),
  )
  if (same) return `${same.name} is already on the list, on ${toDayIso(same.date)}.`

  const today = nairobiDay(new Date())
  const year = Number(date.slice(0, 4))
  const next = [year - 1, year, year + 1]
    .flatMap((y) => [
      ...yearlyOnes(rows).flatMap(({ last, monthAndDay }) => (last.id !== exceptId && y > last.year ? { name: last.name, day: sameDayIn(y, monthAndDay) } : [])),
      ...HOLIDAY_KEYS.flatMap((key) => {
        const day = expectedHolidayDate(key, y)
        return day && !rows.some((row) => row.holiday_key === key && row.year === y) ? { name: HOLIDAYS[key].name, day } : []
      }),
    ])
    .find((h) => h.day > today && isNear(h.day, date) && sameHolidayName(name, h.name))
  return next ? `${next.name} repeats every year, and comes next on ${next.day}.` : null
}

/**
 * Why a holiday can't come back every year: another with nearly the same name already does, on nearly the same day, and
 * every later year would have both. One that is skipped this year counts, as it comes back. So do ours with a fixed
 * day; the others are on another day each year, and planning leaves out one that meets them.
 */
export async function alreadyYearly(wanted: Pick<HolidayGreeting, "holiday_key" | "year" | "name" | "date"> & { id?: number }): Promise<string | null> {
  const rows = await prisma.holidayGreeting.findMany({ orderBy: { year: "desc" } })
  // Its latest year decides its later ones, also when an earlier one is changed.
  const own = [wanted, ...rows.filter((r) => r.holiday_key === wanted.holiday_key && r.id !== wanted.id)].sort((a, b) => b.year - a.year)
  const { name } = own[0]!
  const monthAndDay = dayOfYear(own)
  const other = [
    ...HOLIDAY_KEYS.flatMap((key) => ("month" in HOLIDAYS[key].rule ? { key: key as string, name: HOLIDAYS[key].name, monthAndDay: expectedHolidayDate(key, wanted.year)!.slice(5) } : [])),
    ...yearlyOnes(rows).map(({ last, monthAndDay }) => ({ key: last.holiday_key, name: last.name, monthAndDay })),
  ].find((o) => o.key !== wanted.holiday_key && sameHolidayName(name, o.name) && nearEveryYear(monthAndDay, o.monthAndDay))
  if (!other) return null

  const today = nairobiDay(new Date())
  const thisYear = Number(today.slice(0, 4))
  const next = [thisYear, thisYear + 1, thisYear + 2]
    .flatMap((year) => {
      const row = rows.find((r) => r.holiday_key === other.key && r.year === year)
      return row?.status === "skipped" ? [] : row ? toDayIso(row.date) : sameDayIn(year, other.monthAndDay)
    })
    .find((day) => day > today)
  return `${other.name} already repeats every year, and comes next on ${next}. Keep this one for this year only.`
}

/** The key for a holiday ops adds. Rows with one key are one holiday over the years, so another with that name gets its own. */
export async function freeHolidayKey(name: string, date: string): Promise<string> {
  const key = customHolidayKey(name)
  const rows = await prisma.holidayGreeting.findMany({ where: { holiday_key: { startsWith: key } }, select: { holiday_key: true } })
  const used = new Set(rows.map((r) => r.holiday_key))
  if (!used.has(key)) return key
  // The one added for this date may have moved since, and keeps its key.
  const dated = `${key}_${date}`
  let free = dated
  for (let n = 2; used.has(free); n += 1) free = `${dated}_${n}`
  return free
}

/** Muslim holidays that fall a second time in a year. A holiday has one row a year, so ops adds these by hand. */
export function holidaysToAdd(rows: HolidayRow[], today: string): HolidayListDto["to_add"] {
  const thisYear = Number(today.slice(0, 4))
  return HOLIDAY_KEYS.flatMap((key) =>
    [thisYear, thisYear + 1].flatMap((year) => {
      const date = secondHolidayDate(key, year)
      if (!date || date < today || date > lastPlannedDay(today)) return []
      const { name } = HOLIDAYS[key]
      const added = rows.some((row) => sameHolidayName(row.name, name) && isNear(toDayIso(row.date), date))
      return added ? [] : [{ name, date }]
    }),
  )
}

export function toHolidayDto(row: HolidayGreeting, today: string, quiet: Map<number, string>): HolidayGreetingDto {
  const needsConfirmation = holidayNeedsConfirmation(row.holiday_key)
  return {
    id: row.id,
    holiday_key: row.holiday_key,
    year: row.year,
    name: row.name,
    date: toDayIso(row.date),
    needs_confirmation: needsConfirmation,
    confirm_range: needsConfirmation && row.status === "planned" ? holidayConfirmRange(expectedDay(row), today) : null,
    date_confirmed: row.date_confirmed_at !== null,
    date_confirmed_by: row.date_confirmed_by,
    enabled: row.enabled,
    channels: row.channels as OutreachChannel[],
    audiences: row.audiences as NotificationAudience[],
    title: row.title,
    body: row.body,
    email_subject: row.email_subject,
    email_body: row.email_body,
    image_url: row.image_url,
    image_alt: row.image_alt,
    repeats_yearly: isKnown(row.holiday_key) || row.repeats_yearly,
    status: row.status as HolidayStatus,
    sent_at: row.sent_at?.toISOString() ?? null,
    broadcast_id: row.broadcast_id,
    inbox_only_for: quiet.get(row.id) ?? null,
    updated_by_email: row.updated_by_email,
    updated_at: row.updated_at.toISOString(),
  }
}

/** One holiday as the list shows it. */
export async function holidayDto(id: number, today: string): Promise<HolidayGreetingDto | null> {
  const row = await prisma.holidayGreeting.findUnique({ where: { id }, include: WITH_SENT })
  if (!row) return null
  return toHolidayDto(row, today, inboxOnly(await loadHolidays(today), today))
}
