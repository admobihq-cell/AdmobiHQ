import { DAYPARTS } from "./analytics"
import { HOLD_DAYS, type BookingCreateInput, type BookingCustomerMatch } from "./bookings"
import { splitCampaignList } from "./enums"
import type { CampaignDto, LeadDto } from "./types"

/** The booking form as it is typed, shared by the ops web app and the ops phone app. */

/** Why a booking was refused with a question: is this a customer we have, or a booking already made? */
export type BookingConflict = { matches?: BookingCustomerMatch[]; duplicate?: { id: number; name: string } }

export const HOLD_DAY_OPTIONS = Array.from({ length: HOLD_DAYS.max }, (_, i) => ({ value: String(i + 1), label: i === 0 ? "1 day" : `${i + 1} days` }))

type Brief = BookingCreateInput["brief"]
type Contact = { contactName: string; email: string | null; phone: string | null }

export type BookingBriefForm = {
  name: string
  objective: string
  markets: string[]
  format: string
  budget: string
  startsOn: string
  endsOn: string
  slotSeconds: string
  dayparts: string[]
  bikes: string
  bikeSides: string
  notes: string
}

export const emptyBookingBrief: BookingBriefForm = {
  name: "", objective: "awareness", markets: [], format: "taxi_top", budget: "", startsOn: "", endsOn: "",
  slotSeconds: "15", dayparts: [...DAYPARTS], bikes: "1", bikeSides: "1", notes: "",
}

export function bookingBriefFrom(c: CampaignDto): BookingBriefForm {
  return {
    name: c.name,
    objective: splitCampaignList(c.objective)[0] ?? "awareness",
    markets: splitCampaignList(c.market),
    format: c.format,
    budget: c.budget_kes ? String(Number(c.budget_kes)) : "",
    startsOn: c.starts_on ?? "",
    endsOn: c.ends_on ?? "",
    slotSeconds: String(c.slot_seconds ?? 15),
    dayparts: c.dayparts ? splitCampaignList(c.dayparts) : [...DAYPARTS],
    bikes: String(c.bikes ?? 1),
    bikeSides: String(c.bike_sides ?? 1),
    notes: c.notes ?? "",
  }
}

/** What the API takes, or the first thing still missing. */
export function readBookingBrief(f: BookingBriefForm): { brief: Brief } | { error: string } {
  const budget = Number(f.budget.replace(/[, ]/g, ""))
  if (!f.name.trim()) return { error: "Give the campaign a name" }
  if (!f.markets.length) return { error: "Pick at least one area" }
  if (!f.startsOn || !f.endsOn) return { error: "Pick the start and end dates" }
  if (f.endsOn < f.startsOn) return { error: "The end date is before the start date" }
  if (!(budget > 0)) return { error: "Enter the budget in KES" }
  const taxi = f.format !== "delivery_bike"
  const bikes = f.format !== "taxi_top"
  if (taxi && !f.dayparts.length) return { error: "Pick at least one time of day" }
  if (bikes && !(Number(f.bikes) >= 1)) return { error: "Enter how many bikes" }
  return {
    brief: {
      name: f.name.trim(),
      objective: f.objective,
      market: f.markets.join(", "),
      format: f.format as Brief["format"],
      budget_kes: budget,
      starts_on: f.startsOn,
      ends_on: f.endsOn,
      ...(taxi ? { slot_seconds: Number(f.slotSeconds), dayparts: f.dayparts.join(", ") } : {}),
      ...(bikes ? { bikes: Math.round(Number(f.bikes)), bike_sides: Number(f.bikeSides) } : {}),
      notes: f.notes.trim(),
    },
  }
}

export type BookingContactForm = { contactName: string; email: string; phone: string }

export function readBookingContact(c: BookingContactForm): { contact: Contact } | { error: string } {
  const email = c.email.trim() || null
  const phone = c.phone.trim() || null
  if (!c.contactName.trim()) return { error: "Enter who you spoke to" }
  if (!email && !phone) return { error: "Enter a phone number or an email" }
  return { contact: { contactName: c.contactName.trim(), email, phone } }
}

/** What a lead already told us. */
export function bookingFromLead(lead: LeadDto): { company: string; contact: BookingContactForm; brief: BookingBriefForm } {
  return {
    company: lead.company_name,
    contact: { contactName: lead.contact_name, email: lead.email, phone: lead.phone ?? "" },
    brief: {
      ...emptyBookingBrief,
      name: `${lead.company_name} campaign`.slice(0, 120),
      startsOn: lead.campaign_start_date?.slice(0, 10) ?? "",
      notes: lead.additional_info ?? "",
    },
  }
}
