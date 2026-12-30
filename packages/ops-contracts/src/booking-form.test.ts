import { describe, expect, it } from "vitest"

import { bookingFromLead, emptyBookingBrief, readBookingBrief, readBookingContact } from "./booking-form"
import { bookingCreateSchema } from "./bookings"
import type { LeadDto } from "./types"

const full = { ...emptyBookingBrief, name: " Launch ", markets: ["CBD", "Karen"], budget: "50,000", startsOn: "2027-03-01", endsOn: "2027-03-10" }

describe("the booking form", () => {
  it("names the first thing still missing", () => {
    expect(readBookingBrief(emptyBookingBrief)).toEqual({ error: "Give the campaign a name" })
    expect(readBookingBrief({ ...full, markets: [] })).toEqual({ error: "Pick at least one area" })
    expect(readBookingBrief({ ...full, endsOn: "2027-02-01" })).toEqual({ error: "The end date is before the start date" })
    expect(readBookingBrief({ ...full, budget: "abc" })).toEqual({ error: "Enter the budget in KES" })
    expect(readBookingContact({ contactName: "Amina", email: " ", phone: "" })).toEqual({ error: "Enter a phone number or an email" })
  })

  it.each(["taxi_top", "delivery_bike", "both"])("sends what the API accepts for %s", (format) => {
    const what = readBookingBrief({ ...full, format, bikes: "4" })
    const who = readBookingContact({ contactName: "Amina", email: "a@example.com", phone: "" })
    if ("error" in what || "error" in who) throw new Error("refused")
    expect(what.brief).toMatchObject({ name: "Launch", market: "CBD, Karen", budget_kes: 50000 })
    expect("bikes" in what.brief).toBe(format !== "taxi_top")
    expect("dayparts" in what.brief).toBe(format !== "delivery_bike")
    expect(bookingCreateSchema.safeParse({ company: "Java", ...who.contact, brief: what.brief }).success).toBe(true)
  })

  it("starts from what a lead sent", () => {
    const lead = { company_name: "Java", contact_name: "Lee", email: "lee@example.com", phone: null, campaign_start_date: "2027-02-01T00:00:00Z", additional_info: null } as LeadDto
    expect(bookingFromLead(lead)).toMatchObject({ company: "Java", contact: { contactName: "Lee", phone: "" }, brief: { name: "Java campaign", startsOn: "2027-02-01", notes: "" } })
  })
})
