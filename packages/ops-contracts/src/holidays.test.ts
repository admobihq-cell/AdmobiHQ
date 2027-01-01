import { describe, expect, it } from "vitest"

import {
  customHolidayKey,
  defaultHolidayChannels,
  easterSunday,
  expectedHolidayDate,
  HOLIDAY_KEYS,
  HOLIDAYS,
  holidayConfirmRange,
  holidayCreateSchema,
  holidayIsOpen,
  holidayNeedsConfirmation,
  confirmingSendsNow, describeHolidayAudience, holidayNote, holidayRepeats, holidayState, holidayTurnOnQuestion, sameDayIn, sameHolidayName, secondHolidayDate, type HolidayGreetingDto,
  holidayUpdateSchema,
} from "./holidays"

it("works out Easter", () => {
  const known = [
    "2024-03-31", "2025-04-20", "2026-04-05", "2027-03-28", "2028-04-16", "2029-04-01", "2030-04-21", "2031-04-13", "2032-03-28",
    "2033-04-17", "2034-04-09", "2035-03-25", "2036-04-13", "2037-04-05", "2038-04-25",
  ]
  expect(known.map((day) => easterSunday(Number(day.slice(0, 4))))).toEqual(known)
  for (let year = 2024; year < 2100; year += 1) expect(new Date(easterSunday(year)).getUTCDay(), String(year)).toBe(0)
})

it("expects the Muslim holidays when the published Umm al-Qura table does", () => {
  // R. H. van Gent, Utrecht University: webspace.science.uu.nl/~gent0113/islam/ummalqura_principal.htm
  const published = {
    2027: ["2027-02-08", "2027-03-09", "2027-05-16", "2027-06-06", "2027-08-14"],
    2028: ["2028-01-28", "2028-02-26", "2028-05-05", "2028-05-25", "2028-08-03"],
    2029: ["2029-01-16", "2029-02-14", "2029-04-24"],
  }
  const keys = ["ramadan", "eid_al_fitr", "eid_al_adha", "islamic_new_year", "mawlid"] as const
  for (const [year, days] of Object.entries(published)) expect(days.map((_, i) => expectedHolidayDate(keys[i]!, Number(year)))).toEqual(days)
})

it("keeps fixed dates on the same day every year", () => {
  for (const year of [2027, 2028, 2031, 2040]) {
    expect(expectedHolidayDate("new_year", year)).toBe(`${year}-01-01`)
    expect(expectedHolidayDate("jamhuri_day", year)).toBe(`${year}-12-12`)
    expect(expectedHolidayDate("boxing_day", year)).toBe(`${year}-12-26`)
  }
})

it("lets ops confirm a day close to the expected one, and never one that has passed", () => {
  expect(holidayConfirmRange("2027-03-09", "2027-02-20")).toEqual({ min: "2027-03-06", max: "2027-03-12" })
  expect(holidayConfirmRange("2027-03-09", "2027-03-10")).toEqual({ min: "2027-03-10", max: "2027-03-12" })
  expect(holidayConfirmRange("2027-03-09", "2027-03-12")).toEqual({ min: "2027-03-12", max: "2027-03-12" })
  expect(holidayConfirmRange("2027-03-09", "2027-03-13")).toBeNull()
})

it("says where a greeting stands", () => {
  const day = "2027-03-09"
  const h = { status: "planned" as const, enabled: true, date: day, needs_confirmation: false, date_confirmed: false, confirm_range: null }
  const moon = { ...h, needs_confirmation: true, confirm_range: { min: day, max: day } }
  expect(holidayState(h, "2027-03-08")).toBe("planned")
  expect(holidayState(h, day)).toBe("today")
  expect(holidayState(h, "2027-03-10")).toBe("missed")
  expect(holidayState({ ...h, enabled: false }, day)).toBe("off")
  expect(holidayState(moon, "2027-03-10")).toBe("confirm")
  expect(holidayState({ ...moon, confirm_range: null }, "2027-03-20")).toBe("missed")
  expect(holidayState({ ...moon, date_confirmed: true }, day)).toBe("today")
  expect(holidayState({ ...h, status: "sent" }, day)).toBe("sent")
  expect(holidayIsOpen(h, "2027-03-10")).toBe(false)
  expect(holidayIsOpen(moon, "2027-03-10")).toBe(true)
  expect(holidayIsOpen({ ...h, status: "sending" }, day)).toBe(false)
})

it("knows when each holiday is expected", () => {
  expect(HOLIDAY_KEYS.map((key) => [key, expectedHolidayDate(key, 2027)])).toEqual([
    ["new_year", "2027-01-01"],
    ["ramadan", "2027-02-08"],
    ["eid_al_fitr", "2027-03-09"],
    ["easter", "2027-03-28"],
    ["labour_day", "2027-05-01"],
    ["eid_al_adha", "2027-05-16"],
    ["madaraka_day", "2027-06-01"],
    ["islamic_new_year", "2027-06-06"],
    ["mawlid", "2027-08-14"],
    ["mazingira_day", "2027-10-10"],
    ["mashujaa_day", "2027-10-20"],
    ["diwali", "2027-10-28"],
    ["jamhuri_day", "2027-12-12"],
    ["christmas", "2027-12-25"],
    ["boxing_day", "2027-12-26"],
  ])
  expect(expectedHolidayDate("diwali", 2028)).toBe("2028-10-17")
  expect(expectedHolidayDate("diwali", 2036)).toBeNull()
})

it("needs ops to confirm only the dates nobody can work out", () => {
  expect(HOLIDAY_KEYS.filter(holidayNeedsConfirmation)).toEqual(["ramadan", "eid_al_fitr", "eid_al_adha", "islamic_new_year", "mawlid", "diwali"])
  expect(holidayNeedsConfirmation("custom_founders-day")).toBe(false)
})

it("emails only the six biggest, and leaves three off", () => {
  const emailed = HOLIDAY_KEYS.filter((key) => defaultHolidayChannels(key).includes("email"))
  expect(emailed).toEqual(["new_year", "eid_al_fitr", "easter", "eid_al_adha", "jamhuri_day", "christmas"])
  expect(HOLIDAY_KEYS.filter((key) => !HOLIDAYS[key].onByDefault)).toEqual(["islamic_new_year", "mawlid", "boxing_day"])
})

it("has default wording that passes its own rules", () => {
  for (const key of HOLIDAY_KEYS) {
    const { name, title, body, email } = HOLIDAYS[key]
    const result = holidayCreateSchema.safeParse({
      name, title, body, date: "2027-01-01", channels: defaultHolidayChannels(key), audiences: ["customer", "driver"],
      email_subject: email?.subject ?? null, email_body: email?.body ?? null,
    })
    expect(result.success, key).toBe(true)
  }
})

it("refuses email without an email to send, a date that doesn't exist and unknown fields", () => {
  const valid = { name: "Founders' Day", date: "2027-07-01", channels: ["push"], audiences: ["driver"], title: "Hello", body: "Hello" }
  expect(holidayCreateSchema.safeParse(valid).success).toBe(true)
  expect(holidayCreateSchema.safeParse({ ...valid, channels: ["email"] }).success).toBe(false)
  expect(holidayCreateSchema.safeParse({ ...valid, date: "2027-02-30" }).success).toBe(false)
  expect(holidayCreateSchema.safeParse({ ...valid, audiences: [] }).success).toBe(false)
  expect(holidayCreateSchema.safeParse({ ...valid, audiences: ["driver", "driver"] }).success).toBe(false)
  expect(holidayCreateSchema.safeParse({ ...valid, channels: ["push", "push"] }).success).toBe(false)
  expect(holidayCreateSchema.safeParse({ ...valid, channels: ["in_app", "push"], audiences: ["customer", "driver"] }).success).toBe(true)
  expect(holidayCreateSchema.safeParse({ ...valid, status: "sent" }).success).toBe(false)
  // An edit changes only what it names: a default here would switch the holiday back on.
  expect(holidayUpdateSchema.parse({ title: "Hi" })).toEqual({ title: "Hi" })
  expect(holidayUpdateSchema.safeParse({}).success).toBe(false)
  expect(customHolidayKey(valid.name)).toBe("custom_founders-day")
})

describe("what ops reads about a greeting", () => {
  const day = (date: string, over = {}) => ({
    status: "planned" as const, enabled: true, date, needs_confirmation: false, date_confirmed: false, confirm_range: null, inbox_only_for: null,
    holiday_key: "christmas", year: 2027, ...over,
  })

  it("explains what happens next, and only then", () => {
    expect(holidayNote(day("2027-12-25"), "2027-12-01")).toBeNull()
    expect(holidayNote(day("2027-12-25"), "2027-12-25")).toContain("8 am")
    expect(holidayNote(day("2027-12-25"), "2027-12-26")).toContain("sent late")
    expect(holidayNote(day("2027-12-26", { inbox_only_for: "Christmas Day" }), "2027-12-01")).toBe("Inbox only, because Christmas Day is within a day and goes out in full.")
    expect(holidayNote(day("2027-12-26", { inbox_only_for: "Christmas Day", enabled: false }), "2027-12-01")).toBeNull()
  })

  it("names who gets it", () => {
    expect(describeHolidayAudience(["customer", "driver"])).toBe("Advertisers and drivers")
    expect(describeHolidayAudience(["driver"])).toBe("Drivers")
  })
})

it("knows when a Muslim holiday falls twice in a year", () => {
  expect([expectedHolidayDate("ramadan", 2030), secondHolidayDate("ramadan", 2030)]).toEqual(["2030-01-05", "2030-12-26"])
  expect([expectedHolidayDate("eid_al_fitr", 2033), secondHolidayDate("eid_al_fitr", 2033)]).toEqual(["2033-01-03", "2033-12-23"])
  expect(secondHolidayDate("eid_al_fitr", 2030)).toBeNull()
  expect(secondHolidayDate("christmas", 2030)).toBeNull()
})

it("says many calendars show another day for Diwali 2027, until it is confirmed", () => {
  const diwali = {
    status: "planned" as const, enabled: true, date: "2027-10-28", needs_confirmation: true, date_confirmed: false,
    confirm_range: { min: "2027-10-25", max: "2027-10-31" }, inbox_only_for: null, holiday_key: "diwali", year: 2027,
  }
  expect(holidayNote(diwali, "2027-10-20")).toContain("29 October")
  expect(holidayNote({ ...diwali, date_confirmed: true }, "2027-10-20")).toBeNull()
  expect(holidayNote({ ...diwali, year: 2028 }, "2027-10-20")).not.toContain("29 October")
})

it("knows one holiday by two names", () => {
  expect(sameHolidayName("Christmas", "christmas  DAY")).toBe(true)
  expect(sameHolidayName("Boxing Day", "Labour Day")).toBe(false)
  expect(sameHolidayName("Day", "Day")).toBe(false)
})

it("keeps the day and month of a repeated holiday", () => {
  expect(sameDayIn(2029, "02-29")).toBe("2029-02-28")
  expect(sameDayIn(2032, "02-29")).toBe("2032-02-29")
  expect(sameDayIn(2029, "07-10")).toBe("2029-07-10")
  expect(holidayRepeats({ holiday_key: "custom_x", repeats_yearly: false })).toBe("This year only")
  expect(holidayRepeats({ holiday_key: "christmas", repeats_yearly: true })).toBeNull()
})

it("asks before a greeting is switched on only when that sends it today", () => {
  const h = {
    name: "Christmas Day", holiday_key: "christmas", year: 2027, status: "planned", enabled: false, date: "2027-12-25", needs_confirmation: false,
    date_confirmed: false, confirm_range: null, inbox_only_for: null, audiences: ["customer", "driver"],
  } as unknown as HolidayGreetingDto
  const at = (iso: string) => new Date(iso)
  expect(holidayTurnOnQuestion(h, true, at("2027-12-25T07:00:00Z"))).toContain("next run today")
  expect(holidayTurnOnQuestion(h, true, at("2027-12-25T15:00:00Z"))).toContain("last run has passed")
  // The 5 pm run has been due, and there is no other today.
  expect(holidayTurnOnQuestion(h, true, at("2027-12-25T13:59:00Z"))).toContain("next run today")
  expect(holidayTurnOnQuestion(h, true, at("2027-12-25T14:30:00Z"))).toMatch(/may be too late today/)
  expect(holidayTurnOnQuestion(h, true, at("2027-12-25T14:30:00Z"))).not.toContain("next run")
  expect(holidayTurnOnQuestion(h, false, at("2027-12-25T07:00:00Z"))).toBeNull()
  expect(holidayTurnOnQuestion(h, true, at("2027-12-24T07:00:00Z"))).toBeNull()
  // An unconfirmed day still waits for someone to confirm it.
  expect(holidayTurnOnQuestion({ ...h, needs_confirmation: true, confirm_range: { min: "2027-12-25", max: "2027-12-28" } }, true, at("2027-12-25T07:00:00Z"))).toBeNull()
})

it("sends on confirming only for today, switched on, and not in the night", () => {
  const sends = (time: string, date = "2027-03-20", enabled = true, on = true) => confirmingSendsNow({ enabled }, date, on, new Date(time))
  expect(sends("2027-03-20T05:00:00Z")).toBe(true)
  // 07:59 in Nairobi.
  expect(sends("2027-03-20T04:59:00Z")).toBe(false)
  expect(sends("2027-03-20T05:00:00Z", "2027-03-21")).toBe(false)
  expect(sends("2027-03-20T05:00:00Z", "2027-03-20", false)).toBe(false)
  expect(sends("2027-03-20T05:00:00Z", "2027-03-20", true, false)).toBe(false)
})
