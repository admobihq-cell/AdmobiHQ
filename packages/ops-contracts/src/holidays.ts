import { z } from "zod"

import { nairobiDay } from "./analytics"
import { slugifyForFilename } from "./format"
import { NOTIFICATION_AUDIENCES, type NotificationAudience } from "./notification-types"
import { jobRunsAgainToday } from "./jobs"
import { outreachFields, type OutreachChannel } from "./outreach"

export const HOLIDAY_KEYS = [
  "new_year",
  "ramadan",
  "eid_al_fitr",
  "easter",
  "labour_day",
  "eid_al_adha",
  "madaraka_day",
  "islamic_new_year",
  "mawlid",
  "mazingira_day",
  "mashujaa_day",
  "diwali",
  "jamhuri_day",
  "christmas",
  "boxing_day",
] as const
export type HolidayKey = (typeof HOLIDAY_KEYS)[number]

type HolidayRule =
  /** The same day every year. */
  | { month: number; day: number }
  | { easter: true }
  /** Depends on the moon being seen, so ops confirms it. Expected from Saudi Arabia's Umm al-Qura calendar; Kenya can be a day later. */
  | { hijriMonth: number; hijriDay: number }
  /** Published dates, `YYYY-MM-DD` by year. */
  | { dates: Record<number, string> }

type Holiday = {
  name: string
  rule: HolidayRule
  onByDefault: boolean
  title: string
  body: string
  /** Null: sent to phones and the inbox only, unless ops writes an email for it. */
  email: { subject: string; body: string } | null
}

/** The wording is the same for everyone: we never guess anyone's religion. */
export const HOLIDAYS: Record<HolidayKey, Holiday> = {
  new_year: {
    name: "New Year's Day",
    rule: { month: 1, day: 1 },
    onByDefault: true,
    title: "Happy New Year",
    body: "Thank you for being with Admobi. We wish you a good year ahead.",
    email: { subject: "Happy New Year from Admobi", body: "Hi {{first_name}},\n\nThank you for being with Admobi. We wish you and the people close to you a good year ahead.\n\nThe Admobi team" },
  },
  ramadan: {
    name: "Ramadan",
    rule: { hijriMonth: 9, hijriDay: 1 },
    onByDefault: true,
    title: "Ramadan Mubarak",
    body: "To everyone observing Ramadan, we wish you a peaceful month.",
    email: null,
  },
  eid_al_fitr: {
    name: "Eid al-Fitr",
    rule: { hijriMonth: 10, hijriDay: 1 },
    onByDefault: true,
    title: "Eid Mubarak",
    body: "To everyone celebrating Eid al-Fitr, we wish you a happy day with the people you love.",
    email: { subject: "Eid Mubarak from Admobi", body: "Hi {{first_name}},\n\nTo everyone celebrating Eid al-Fitr, we wish you a happy and peaceful day with the people you love.\n\nThe Admobi team" },
  },
  easter: {
    name: "Easter",
    rule: { easter: true },
    onByDefault: true,
    title: "Happy Easter",
    body: "To everyone celebrating Easter, we wish you a restful and happy weekend.",
    email: { subject: "Happy Easter from Admobi", body: "Hi {{first_name}},\n\nTo everyone celebrating Easter, we wish you a restful and happy weekend.\n\nThe Admobi team" },
  },
  labour_day: {
    name: "Labour Day",
    rule: { month: 5, day: 1 },
    onByDefault: true,
    title: "Happy Labour Day",
    body: "Thank you for the work you do every day. We hope you get some rest today.",
    email: null,
  },
  eid_al_adha: {
    name: "Eid al-Adha",
    rule: { hijriMonth: 12, hijriDay: 10 },
    onByDefault: true,
    title: "Eid Mubarak",
    body: "To everyone celebrating Eid al-Adha, we wish you a blessed day with the people you love.",
    email: { subject: "Eid Mubarak from Admobi", body: "Hi {{first_name}},\n\nTo everyone celebrating Eid al-Adha, we wish you a blessed and peaceful day with the people you love.\n\nThe Admobi team" },
  },
  madaraka_day: {
    name: "Madaraka Day",
    rule: { month: 6, day: 1 },
    onByDefault: true,
    title: "Happy Madaraka Day",
    body: "We wish you a happy Madaraka Day from all of us at Admobi.",
    email: null,
  },
  islamic_new_year: {
    name: "Islamic New Year",
    rule: { hijriMonth: 1, hijriDay: 1 },
    onByDefault: false,
    title: "Islamic New Year",
    body: "To everyone marking the Islamic New Year, we wish you a peaceful year ahead.",
    email: null,
  },
  mawlid: {
    name: "Mawlid",
    rule: { hijriMonth: 3, hijriDay: 12 },
    onByDefault: false,
    title: "Mawlid greetings",
    body: "To everyone observing Mawlid, we wish you a peaceful day.",
    email: null,
  },
  mazingira_day: {
    name: "Mazingira Day",
    rule: { month: 10, day: 10 },
    onByDefault: true,
    title: "Happy Mazingira Day",
    body: "Today is for looking after the places we live in. Thank you for doing your part.",
    email: null,
  },
  mashujaa_day: {
    name: "Mashujaa Day",
    rule: { month: 10, day: 20 },
    onByDefault: true,
    title: "Happy Mashujaa Day",
    body: "Today we remember Kenya's heroes. We wish you a happy Mashujaa Day.",
    email: null,
  },
  diwali: {
    name: "Diwali",
    // Lakshmi Puja as calculated for Nairobi by drikpanchang.com (geoname-id 184745), read on 1 Jan 2027. In 2027 it is a
    // day later in New Delhi. A year that isn't listed isn't planned.
    rule: {
      dates: {
        2027: "2027-10-28", 2028: "2028-10-17", 2029: "2029-11-05", 2030: "2030-10-26", 2031: "2031-11-14",
        2032: "2032-11-02", 2033: "2033-10-22", 2034: "2034-11-10", 2035: "2035-10-30",
      },
    },
    onByDefault: true,
    title: "Happy Diwali",
    body: "To everyone celebrating Diwali, we wish you light and happiness.",
    email: null,
  },
  jamhuri_day: {
    name: "Jamhuri Day",
    rule: { month: 12, day: 12 },
    onByDefault: true,
    title: "Happy Jamhuri Day",
    body: "We wish you a happy Jamhuri Day from all of us at Admobi.",
    email: { subject: "Happy Jamhuri Day from Admobi", body: "Hi {{first_name}},\n\nToday Kenya celebrates becoming a republic. We wish you a happy Jamhuri Day.\n\nThe Admobi team" },
  },
  christmas: {
    name: "Christmas Day",
    rule: { month: 12, day: 25 },
    onByDefault: true,
    title: "Merry Christmas",
    body: "To everyone celebrating Christmas, we wish you a happy day with the people you love.",
    email: { subject: "Merry Christmas from Admobi", body: "Hi {{first_name}},\n\nTo everyone celebrating Christmas, we wish you a happy and restful day with the people you love.\n\nThe Admobi team" },
  },
  boxing_day: {
    name: "Boxing Day",
    rule: { month: 12, day: 26 },
    onByDefault: false,
    title: "Happy Boxing Day",
    body: "We hope you get some rest today.",
    email: null,
  },
}

const isoDay = (year: number, month: number, day: number) => new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10)

/** Easter Sunday in the Gregorian calendar (the "anonymous" computus). */
export function easterSunday(year: number): string {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const n = h + l - 7 * m + 114
  return isoDay(year, Math.floor(n / 31), (n % 31) + 1)
}

/**
 * The days of `year` with this Hijri month and day. For the server: phones may not have this calendar, so they read
 * dates from the API. There can be two (Ramadan in 2030, Eid al-Fitr in 2033). Only the first is planned, as a holiday
 * has one row a year; the list tells ops to add the second.
 */
function hijriDates(year: number, month: number, day: number): string[] {
  const found: string[] = []
  const format = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { month: "numeric", day: "numeric", timeZone: "UTC" })
  for (let at = Date.UTC(year, 0, 1); at < Date.UTC(year + 1, 0, 1); at += 86_400_000) {
    const parts = format.formatToParts(at)
    const value = (type: "month" | "day") => Number(parts.find((p) => p.type === type)?.value)
    if (value("month") === month && value("day") === day) found.push(new Date(at).toISOString().slice(0, 10))
  }
  return found
}

/** When a holiday is expected that year, `YYYY-MM-DD`. Null when it isn't known. */
export function expectedHolidayDate(key: HolidayKey, year: number): string | null {
  const { rule } = HOLIDAYS[key]
  if ("month" in rule) return isoDay(year, rule.month, rule.day)
  if ("easter" in rule) return easterSunday(year)
  if ("dates" in rule) return rule.dates[year] ?? null
  return hijriDates(year, rule.hijriMonth, rule.hijriDay)[0] ?? null
}

/** The second time a Muslim holiday falls in that year, which nobody plans for ops. Usually null. */
export function secondHolidayDate(key: HolidayKey, year: number): string | null {
  const { rule } = HOLIDAYS[key]
  return "hijriMonth" in rule ? (hijriDates(year, rule.hijriMonth, rule.hijriDay)[1] ?? null) : null
}

/** Names that are the same holiday to a person: "Christmas", "christmas day". */
export function sameHolidayName(a: string, b: string): boolean {
  const plain = (name: string) => slugifyForFilename(name).split("-").filter((word) => word !== "day").join("")
  return plain(a) !== "" && plain(a) === plain(b)
}

/** A repeated holiday keeps its day and month. 29 February is 28 February in a year without one. */
export function sameDayIn(year: number, monthAndDay: string): string {
  const leap = new Date(Date.UTC(year, 1, 29)).getUTCMonth() === 1
  return `${year}-${monthAndDay === "02-29" && !leap ? "02-28" : monthAndDay}`
}

/** What ops should weigh before confirming a date, by key and year. */
const DATE_ADVICE: Record<string, string> = {
  "diwali:2027": "We expect 28 October in Nairobi, but many calendars show 29 October. Ask a local temple before you confirm.",
}

/** Nothing goes out for these until ops confirms the date. */
export function holidayNeedsConfirmation(key: string): boolean {
  if (!Object.hasOwn(HOLIDAYS, key)) return false
  const { rule } = HOLIDAYS[key as HolidayKey]
  return "hijriMonth" in rule || "dates" in rule
}

export const defaultHolidayChannels = (key: HolidayKey): OutreachChannel[] => (HOLIDAYS[key].email ? ["in_app", "push", "email"] : ["in_app", "push"])

/** The key for the first holiday ops adds with this name. The API puts the date behind it for another one. */
export const customHolidayKey = (name: string): string => `custom_${slugifyForFilename(name) || "holiday"}`

export const HOLIDAY_STATUSES = ["planned", "sending", "sent", "failed", "skipped"] as const
export type HolidayStatus = (typeof HOLIDAY_STATUSES)[number]

const fields = {
  name: z.string().trim().min(1, "Give the holiday a name").max(80),
  date: z.iso.date(),
  enabled: z.boolean(),
  channels: outreachFields.channels,
  audiences: z
    .array(z.enum(NOTIFICATION_AUDIENCES))
    .min(1, "Choose who gets it")
    .max(NOTIFICATION_AUDIENCES.length)
    .refine((list) => new Set(list).size === list.length, "Each audience can be listed once"),
  title: outreachFields.title,
  body: outreachFields.body,
  email_subject: outreachFields.emailSubject.nullable(),
  email_body: outreachFields.emailBody.nullable(),
  /** Only a picture from the library, or one of our earlier uploads. */
  image_url: z.string().url().nullable(),
  /** Only for a holiday ops added. The listed ones always repeat. */
  repeats_yearly: z.boolean(),
}

/** Everything a holiday needs to be sent. An edit must pass this too, once merged with the saved row. */
export const holidayCreateSchema = z
  .strictObject({
    ...fields,
    enabled: fields.enabled.default(true),
    email_subject: fields.email_subject.default(null),
    email_body: fields.email_body.default(null),
    image_url: fields.image_url.default(null),
    repeats_yearly: fields.repeats_yearly.default(false),
  })
  .refine((v) => !v.channels.includes("email") || (v.email_subject && v.email_body), {
    message: "Add an email subject and message, or untick Email.",
    path: ["email_subject"],
  })
export type HolidayCreateInput = z.input<typeof holidayCreateSchema>

/** `date` and `name` can change only on a holiday ops added; the others use Confirm date. */
export const holidayUpdateSchema = z
  .strictObject(fields)
  .partial()
  .refine((v) => Object.values(v).some((value) => value !== undefined), "Nothing to update")
export type HolidayUpdateInput = z.infer<typeof holidayUpdateSchema>

/** Confirming today sends at once, or from 8 am when it is still night. */
export const holidayConfirmSchema = z.strictObject({ date: z.iso.date() })
export type HolidayConfirmInput = z.infer<typeof holidayConfirmSchema>

/** Far enough for any moon sighting, near enough to stop a slip of the finger: an accidental date would be sent on. */
export const HOLIDAY_CONFIRM_DAYS = 3

const shiftDay = (day: string, n: number) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10)

/** The days ops may confirm for a holiday expected on `expected`, or null once they have all passed. */
export function holidayConfirmRange(expected: string, today: string): { min: string; max: string } | null {
  const first = shiftDay(expected, -HOLIDAY_CONFIRM_DAYS)
  const max = shiftDay(expected, HOLIDAY_CONFIRM_DAYS)
  return max < today ? null : { min: first > today ? first : today, max }
}

export type HolidayGreetingDto = {
  id: number
  holiday_key: string
  year: number
  name: string
  /** `YYYY-MM-DD`. Only expected until `date_confirmed` when `needs_confirmation`. */
  date: string
  needs_confirmation: boolean
  /** The days that can be confirmed now. Null when there is nothing to confirm. */
  confirm_range: { min: string; max: string } | null
  date_confirmed: boolean
  date_confirmed_by: string | null
  enabled: boolean
  channels: OutreachChannel[]
  audiences: NotificationAudience[]
  title: string
  body: string
  email_subject: string | null
  email_body: string | null
  image_url: string | null
  image_alt: string | null
  /** Always true for a listed holiday. */
  repeats_yearly: boolean
  status: HolidayStatus
  sent_at: string | null
  broadcast_id: number | null
  /** The holiday a day away or less that goes by phone and email instead. This one only reaches inboxes. */
  inbox_only_for: string | null
  updated_by_email: string | null
  updated_at: string
}

/** `greetings_on` is the `holiday_greetings` flag: while it is off nothing is sent. */
export type HolidayListDto = {
  items: HolidayGreetingDto[]
  greetings_on: boolean
  /** Holidays that fall a second time this year, for ops to add by hand. */
  to_add: { name: string; date: string }[]
}

type HolidayState = "confirm" | "today" | "planned" | "off" | "skipped" | "sending" | "sent" | "failed" | "missed"

/** Where a greeting stands on `today` (a Nairobi day), for both ops apps. */
export function holidayState(
  h: Pick<HolidayGreetingDto, "status" | "enabled" | "date" | "needs_confirmation" | "date_confirmed" | "confirm_range">,
  today: string,
): HolidayState {
  if (h.status !== "planned") return h.status
  const unconfirmed = h.needs_confirmation && !h.date_confirmed
  if (unconfirmed ? !h.confirm_range : h.date < today) return h.enabled ? "missed" : "off"
  if (!h.enabled) return "off"
  if (unconfirmed) return "confirm"
  return h.date === today ? "today" : "planned"
}

export const HOLIDAY_STATE_LABELS: Record<HolidayState, string> = {
  confirm: "Confirm the date",
  today: "Goes today",
  planned: "Planned",
  off: "Off",
  skipped: "Skipped",
  sending: "Sending",
  sent: "Sent",
  failed: "Failed",
  missed: "Not sent",
}

/** What someone in ops should know about where it stands, if anything. */
export function holidayNote(h: Parameters<typeof holidayState>[0] & Pick<HolidayGreetingDto, "inbox_only_for" | "holiday_key" | "year">, today: string): string | null {
  const state = holidayState(h, today)
  const inboxOnly = h.inbox_only_for ? `Inbox only, because ${h.inbox_only_for} is within a day and goes out in full.` : null
  const own = {
    confirm: ["This is the expected day. Nothing goes out until someone confirms it.", DATE_ADVICE[`${h.holiday_key}:${h.year}`]].filter(Boolean).join(" "),
    today: "Goes out soon after 8 am. If it couldn't, it is tried again at 11 am, 2 pm and 5 pm.",
    sending: "Going out now. Anything left is sent at the next run today: 11 am, 2 pm or 5 pm.",
    failed: "It started but reached nobody. Nothing is sent late.",
    missed: "The day passed without a greeting. Nothing is sent late.",
    planned: null,
    off: null,
    skipped: null,
    sent: null,
  }[state]
  return [own, state === "confirm" || state === "today" || state === "planned" ? inboxOnly : null].filter(Boolean).join(" ") || null
}

/** The first hour, in Nairobi, a greeting may start: nobody is greeted in the night. */
export const FIRST_GREETING_HOUR = 8
/** The hour, in Nairobi, from which a greeting that hasn't started stays unsent: nobody is greeted in the evening. */
export const LAST_GREETING_HOUR = 18

/** Nairobi is three hours ahead of UTC all year. */
export const nairobiHour = (now: Date) => (now.getUTCHours() + 3) % 24

/** Whether confirming `date` starts sending at once. In the night the morning run sends it instead. */
export const confirmingSendsNow = (h: Pick<HolidayGreetingDto, "enabled">, date: string, greetingsOn: boolean, now: Date): boolean =>
  date === nairobiDay(now) && h.enabled && greetingsOn && nairobiHour(now) >= FIRST_GREETING_HOUR

/** What to ask before switching a greeting on, when that can send it today. Null when there is nothing to ask. */
export function holidayTurnOnQuestion(h: HolidayGreetingDto, greetingsOn: boolean, now: Date): string | null {
  const today = nairobiDay(now)
  if (h.enabled || !greetingsOn || holidayState({ ...h, enabled: true }, today) !== "today") return null
  if (nairobiHour(now) >= LAST_GREETING_HOUR) return `${h.name} is today, but the last run has passed. No greeting goes out this year.`
  if (!jobRunsAgainToday("holiday_greetings", now)) return `${h.name} is today, and today's last run was due at 5 pm, so it may be too late today. If it still goes out, it can't be called back.`
  return `${h.name} is today, so the greeting goes to ${describeHolidayAudience(h.audiences).toLowerCase()} at the next run today. It can't be called back.`
}

/** "Every year" or "This year only", for a holiday ops added. Null for a listed one, which always repeats. */
export const holidayRepeats = (h: Pick<HolidayGreetingDto, "holiday_key" | "repeats_yearly">): string | null =>
  h.holiday_key.startsWith("custom_") ? (h.repeats_yearly ? "Every year" : "This year only") : null

/** Who gets it, in words. */
export const describeHolidayAudience = (audiences: readonly NotificationAudience[]): string =>
  [audiences.includes("customer") ? "advertisers" : "", audiences.includes("driver") ? "drivers" : ""].filter(Boolean).join(" and ").replace(/^./, (c) => c.toUpperCase())

/** Whether it can still be changed, confirmed or skipped. */
export const holidayIsOpen = (h: Parameters<typeof holidayState>[0], today: string): boolean =>
  h.status === "planned" && (h.needs_confirmation && !h.date_confirmed ? h.confirm_range !== null : h.date >= today)

/** The saved greeting as it would go out now, and to how many people. */
export type HolidayPreviewDto = {
  people: Record<NotificationAudience, number>
  email_html: string | null
  /** It has an email, but emails can't go until the server has UNSUBSCRIBE_SECRET. */
  emails_held: boolean
}
