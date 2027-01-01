import { expect, it } from "vitest"

import {
  customHolidayKey,
  defaultHolidayChannels,
  easterSunday,
  expectedHolidayDate,
  HOLIDAY_KEYS,
  HOLIDAYS,
  holidayCreateSchema,
  holidayNeedsConfirmation,
  holidayUpdateSchema,
} from "./holidays"

it("works out Easter", () => {
  expect([2027, 2028, 2029, 2030, 2038].map(easterSunday)).toEqual(["2027-03-28", "2028-04-16", "2029-04-01", "2030-04-21", "2038-04-25"])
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
    ["diwali", "2027-10-29"],
    ["jamhuri_day", "2027-12-12"],
    ["christmas", "2027-12-25"],
    ["boxing_day", "2027-12-26"],
  ])
  expect(expectedHolidayDate("diwali", 2028)).toBe("2028-10-17")
  expect(expectedHolidayDate("diwali", 2029)).toBeNull()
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
