import { z } from "zod"

import { nairobiDay } from "./analytics"
import type { CampaignFlightPhase } from "./enums"
import { campaignFieldsSchema, flightWindowIsOrdered, FLIGHT_WINDOW_ISSUE } from "./schemas"

/**
 * Ops books a campaign for a customer who called or emailed and has no account.
 * Design: docs/superpowers/specs/2026-12-30-ops-assisted-booking-design.md
 */

export const HOLD_DAYS = { min: 1, max: 7, default: 3 } as const

const DAY_MS = 86_400_000
/** Midnight in Nairobi (UTC+3, no daylight saving) at the start of `day`. */
const nairobiMidnight = (day: string) => new Date(`${day}T00:00:00+03:00`)

/**
 * When an unpaid booking's space is released: `days` from now, but never into the campaign's first day.
 * One that starts today or tomorrow has until the end of today.
 */
export function holdDeadline(days: number, startsOn: string, now: Date = new Date()): Date {
  const wanted = now.getTime() + days * DAY_MS
  const endOfToday = nairobiMidnight(nairobiDay(now)).getTime() + DAY_MS
  return new Date(Math.min(wanted, Math.max(endOfToday, nairobiMidnight(startsOn).getTime())))
}

const contactFields = {
  contactName: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().email().nullable().default(null),
  phone: z.string().trim().min(1).max(40).nullable().default(null),
}
const holdDaysSchema = z.number().int().min(HOLD_DAYS.min).max(HOLD_DAYS.max)

const briefSchema = campaignFieldsSchema
  .omit({ contact_name: true, contact_email: true, contact_phone: true })
  .required({ market: true, format: true, budget_kes: true, starts_on: true, ends_on: true })

export const bookingCreateSchema = z
  .object({
    /** An existing organization, or null to make one. */
    orgId: z.number().int().positive().nullable().default(null),
    company: z.string().trim().min(1).max(160),
    ...contactFields,
    brief: briefSchema.refine(flightWindowIsOrdered, FLIGHT_WINDOW_ISSUE),
    holdDays: holdDaysSchema.default(HOLD_DAYS.default),
    leadId: z.number().int().positive().nullable().default(null),
    sendLink: z.boolean().default(true),
    /** Ops saw the "this may be the same customer" warning and wants to go on. */
    confirmed: z.boolean().default(false),
  })
  .refine((b) => b.email || b.phone, { message: "Add a phone number or an email", path: ["phone"] })
export type BookingCreateInput = z.input<typeof bookingCreateSchema>

export const bookingUpdateSchema = z.object({
  contact: z
    .object(contactFields)
    .refine((b) => b.email || b.phone, { message: "Add a phone number or an email", path: ["phone"] })
    .optional(),
  brief: briefSchema.partial().refine(flightWindowIsOrdered, FLIGHT_WINDOW_ISSUE).optional(),
  /** Restarts the hold: this many days from now. */
  holdDays: holdDaysSchema.optional(),
})
export type BookingUpdateInput = z.input<typeof bookingUpdateSchema>

export const BOOKING_PAYMENT_METHODS = ["bank", "mpesa", "cheque", "cash"] as const
export const bookingPaymentSchema = z.object({
  amountKes: z.number().positive().max(1_000_000_000),
  method: z.enum(BOOKING_PAYMENT_METHODS),
  /** What the bank or M-Pesa calls it. Unique, so the same transfer can't be recorded twice. */
  reference: z.string().trim().min(3).max(120),
})
export type BookingPaymentInput = z.infer<typeof bookingPaymentSchema>

export const bookingLinkSchema = z.object({ email: z.boolean().default(false) })
export const bookingCheckoutSchema = z.object({ email: z.string().trim().toLowerCase().email().optional() })

/** Where an ops booking stands, derived from its campaign. */
export const BOOKING_STAGES = [
  "awaiting_payment",
  "hold_lapsed",
  "needs_artwork",
  "changes_requested",
  "in_review",
  "approved",
  "rejected",
  "cancelled",
] as const
export type BookingStage = (typeof BOOKING_STAGES)[number]

export const BOOKING_STAGE_LABELS: Record<BookingStage, string> = {
  awaiting_payment: "Waiting for payment",
  hold_lapsed: "Hold ended",
  needs_artwork: "Paid, waiting for artwork",
  changes_requested: "Changes needed",
  in_review: "In review",
  approved: "Approved",
  rejected: "Not approved",
  cancelled: "Cancelled",
}

/** `reviewerAsked`: a reviewer said what to change. They must read that, also when artwork is missing. */
export function bookingStage(
  c: { status: string; holdUntil: string | null; missingArtwork: boolean; reviewerAsked?: boolean },
  now: Date = new Date(),
): BookingStage {
  switch (c.status) {
    case "submitted":
      return "in_review"
    case "approved":
    case "rejected":
    case "cancelled":
      return c.status
    case "changes_requested":
      return c.missingArtwork && !c.reviewerAsked ? "needs_artwork" : "changes_requested"
    default:
      return c.holdUntil && new Date(c.holdUntil) > now ? "awaiting_payment" : "hold_lapsed"
  }
}

export type BookingFileDto = { id: number; name: string; addedBy: string | null; removable: boolean }

type BookingSummary = {
  stage: BookingStage
  company: string
  campaignName: string
  market: string | null
  format: string
  startsOn: string | null
  endsOn: string | null
  budgetKes: number
  /** Still to pay before it can run; 0 once paid. */
  dueKes: number
  holdUntil: string | null
  files: BookingFileDto[]
  /** Panels with no artwork yet, by label. */
  missingArtwork: string[]
  reviewReason: string | null
}

/** What anyone holding the link sees: no email, phone, balance or other campaigns. */
export type PublicBookingDto = BookingSummary & {
  flightPhase: CampaignFlightPhase
  canPay: boolean
  /** Paystack needs an email and we don't have one. */
  needsEmail: boolean
  canUpload: boolean
  canSubmit: boolean
  /** Nobody has an account for this organization yet, and we have an address to send the link to. */
  canClaim: boolean
}

export type OpsBookingDto = BookingSummary & {
  id: number
  orgId: number | null
  /** Nobody can sign in to this organization yet. */
  noAccount: boolean
  contactName: string | null
  email: string | null
  phone: string | null
  bookedBy: string | null
  leadId: number | null
  funded: boolean
  canCancel: boolean
}

export type BookingCustomerMatch = {
  orgId: number
  name: string
  email: string | null
  /** Why it matched, e.g. "Same email". */
  reason: string
  exact: boolean
}

export type BookingCreatedDto = { id: number; url: string; emailed: boolean }

export type BookingPaymentStatusDto = { status: "pending" | "success" | "failed" | "review"; amountKes: number; paidAt: string | null; channel: string | null; invoiceNumber: string | null }
