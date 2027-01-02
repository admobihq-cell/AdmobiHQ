import { describe, expect, it } from "vitest"

import { bookingCreateSchema, bookingStage, holdDeadline } from "./bookings"

describe("holdDeadline", () => {
  // 10:00 in Nairobi.
  const now = new Date("2027-03-10T07:00:00Z")

  it("is the chosen number of days away when the campaign starts later", () => {
    expect(holdDeadline(3, "2027-04-01", now).toISOString()).toBe("2027-03-13T07:00:00.000Z")
  })
  it("ends when the first day starts, in Nairobi time", () => {
    expect(holdDeadline(7, "2027-03-12", now).toISOString()).toBe("2027-03-11T21:00:00.000Z")
  })
  it("gives a campaign starting today or tomorrow until the end of today", () => {
    expect(holdDeadline(3, "2027-03-10", now).toISOString()).toBe("2027-03-10T21:00:00.000Z")
    expect(holdDeadline(3, "2027-03-11", now).toISOString()).toBe("2027-03-10T21:00:00.000Z")
  })
  it("uses the Nairobi day just after midnight there", () => {
    expect(holdDeadline(3, "2027-03-11", new Date("2027-03-10T21:30:00Z")).toISOString()).toBe("2027-03-11T21:00:00.000Z")
  })
})

describe("bookingCreateSchema", () => {
  const brief = { name: "Launch", market: "CBD", format: "taxi_top", budget_kes: 50000, starts_on: "2027-04-01", ends_on: "2027-04-10" }
  const base = { company: "Java", contactName: "Amina", brief }

  it("needs a phone number or an email, and either is enough", () => {
    expect(bookingCreateSchema.safeParse(base).success).toBe(false)
    expect(bookingCreateSchema.safeParse({ ...base, phone: "0712345678" }).success).toBe(true)
    expect(bookingCreateSchema.parse({ ...base, email: " Amina@Java.CO " }).email).toBe("amina@java.co")
  })
  it("limits the hold to 1 to 7 days, 3 unless said", () => {
    expect(bookingCreateSchema.parse({ ...base, phone: "1" }).holdDays).toBe(3)
    expect(bookingCreateSchema.safeParse({ ...base, phone: "1", holdDays: 8 }).success).toBe(false)
    expect(bookingCreateSchema.safeParse({ ...base, phone: "1", holdDays: 0 }).success).toBe(false)
  })
  it("refuses a flight that ends before it starts, or one without a budget", () => {
    expect(bookingCreateSchema.safeParse({ ...base, phone: "1", brief: { ...brief, ends_on: "2027-03-01" } }).success).toBe(false)
    expect(bookingCreateSchema.safeParse({ ...base, phone: "1", brief: { ...brief, budget_kes: undefined } }).success).toBe(false)
  })
})

describe("bookingStage", () => {
  const now = new Date("2027-03-10T07:00:00Z")
  const stage = (status: string, holdUntil: string | null, missingArtwork = false) => bookingStage({ status, holdUntil, missingArtwork }, now)

  it("follows the hold until it is paid, then the artwork, then review", () => {
    expect(stage("draft", "2027-03-11T00:00:00Z")).toBe("awaiting_payment")
    expect(stage("draft", "2027-03-10T06:00:00Z")).toBe("hold_lapsed")
    expect(stage("changes_requested", null, true)).toBe("needs_artwork")
    expect(stage("changes_requested", null)).toBe("changes_requested")
    expect(stage("submitted", null)).toBe("in_review")
    expect(stage("approved", null)).toBe("approved")
  })

  it("puts what a reviewer asked for before artwork that is missing", () => {
    expect(bookingStage({ status: "changes_requested", holdUntil: null, missingArtwork: true, reviewerAsked: true }, now)).toBe("changes_requested")
  })
})
