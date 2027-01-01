import type { HolidayGreeting, Prisma } from "@prisma/client"

import {
  defaultHolidayChannels,
  expectedHolidayDate,
  HOLIDAY_CONFIRM_DAYS,
  HOLIDAY_KEYS,
  holidayConfirmRange,
  holidayNeedsConfirmation,
  HOLIDAYS,
  NOTIFICATION_AUDIENCES,
  toDayIso,
  type HolidayGreetingDto,
  type HolidayKey,
  type HolidayStatus,
  type NotificationAudience,
  type OutreachChannel,
} from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"
import { addDays, dayDate, daysBetween } from "@/lib/reports/period"

export const HOLIDAY_FLAG = "holiday_greetings"

/** The last day the list covers, counted from today. */
export const lastPlannedDay = (today: string) => addDays(today, 364)

const isKnown = (key: string): key is HolidayKey => (HOLIDAY_KEYS as readonly string[]).includes(key)

/** The day it is worked out or published for, whatever ops confirmed. A holiday ops added is on the day they chose. */
const expectedDay = (row: Pick<HolidayGreeting, "holiday_key" | "year" | "date">) =>
  (isKnown(row.holiday_key) ? expectedHolidayDate(row.holiday_key, row.year) : null) ?? toDayIso(row.date)

/** Whether it may go out on its date: nobody has to confirm it, or somebody has. */
export const dateIsSure = (row: Pick<HolidayGreeting, "holiday_key" | "date_confirmed_at">) =>
  !holidayNeedsConfirmation(row.holiday_key) || row.date_confirmed_at !== null

/**
 * Adds the known holidays of the coming 12 months that aren't in the table yet. Each copies the one from the year
 * before, so what ops changed stays changed. It waits until that one is over, or a late edit would be lost.
 */
export async function planHolidays(today: string): Promise<void> {
  const rows = await prisma.holidayGreeting.findMany({ where: { holiday_key: { in: [...HOLIDAY_KEYS] } }, orderBy: { year: "desc" } })
  const thisYear = Number(today.slice(0, 4))
  const missing: Prisma.HolidayGreetingCreateManyInput[] = []
  for (const key of HOLIDAY_KEYS) {
    for (const year of [thisYear, thisYear + 1]) {
      const day = expectedHolidayDate(key, year)
      if (!day || day < today || day > lastPlannedDay(today) || rows.some((r) => r.holiday_key === key && r.year === year)) continue
      const before = rows.find((r) => r.holiday_key === key && r.year < year)
      if (before && ["planned", "sending"].includes(before.status) && toDayIso(before.date) >= addDays(today, -HOLIDAY_CONFIRM_DAYS)) continue
      const { name, title, body, email, onByDefault } = HOLIDAYS[key]
      missing.push({
        holiday_key: key,
        year,
        name,
        date: dayDate(day),
        ...(before
          ? {
              enabled: before.enabled,
              channels: before.channels,
              audiences: before.audiences,
              title: before.title,
              body: before.body,
              email_subject: before.email_subject,
              email_body: before.email_body,
            }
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
  if (missing.length > 0) await prisma.holidayGreeting.createMany({ data: missing, skipDuplicates: true })
}

const WITH_SENT = { broadcast: { select: { channels: true } } } satisfies Prisma.HolidayGreetingInclude
export type HolidayRow = Prisma.HolidayGreetingGetPayload<{ include: typeof WITH_SENT }>

const reachesOut = (channels: string[]) => channels.includes("push") || channels.includes("email")

/**
 * Two greetings a day apart or less are one too many, so only one of them goes by phone and email. The other reaches
 * inboxes only. What already went comes first, then the ones with an email, then the earlier. Returns the quiet ones,
 * each with the name of the one that goes instead.
 */
export function inboxOnly(rows: HolidayRow[], today: string): Map<number, string> {
  const quiet = new Map<number, string>()
  const went = (r: HolidayRow) => r.status === "sent" || r.status === "sending"
  const rank = (r: HolidayRow) => [
    went(r) ? 0 : 1,
    r.channels.includes("email") ? 0 : 1,
    r.date.getTime(),
    isKnown(r.holiday_key) ? HOLIDAY_KEYS.indexOf(r.holiday_key) : HOLIDAY_KEYS.length,
    r.id,
  ]
  const going = rows
    .filter((r) => (went(r) ? reachesOut(r.broadcast?.channels ?? []) : r.status === "planned" && r.enabled && dateIsSure(r) && toDayIso(r.date) >= today && reachesOut(r.channels)))
    .sort((a, b) => {
      const [x, y] = [rank(a), rank(b)]
      const at = x.findIndex((value, i) => value !== y[i])
      return at === -1 ? 0 : x[at]! - y[at]!
    })
  const full: HolidayRow[] = []
  for (const row of going) {
    const other = full.find((f) => Math.abs(daysBetween(toDayIso(f.date), toDayIso(row.date))) <= 1 && f.audiences.some((a) => row.audiences.includes(a)))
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
