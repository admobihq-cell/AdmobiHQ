import { z } from "zod"

import type { OpsPermission } from "./enums"
import { opsAllows, type OpsAccess } from "./ops-access"

/** Parts of Admobi that ops can stop from Settings → Pause switches. The API refuses the action itself. */
export const PAUSE_KEYS = ["payments", "payouts", "bookings", "driver_signups"] as const
export type PauseKey = (typeof PAUSE_KEYS)[number]

export const PAUSE_COPY: Record<PauseKey, { label: string; stops: string; keepsGoing: string; message: string }> = {
  payments: {
    label: "New payments",
    stops: "Customers can't start a payment or top up, including from a booking link.",
    keepsGoing: "A payment page someone already has open can still be paid, and is credited as usual. Refunds still work.",
    message: "Payments are paused for a short while. Please try again later. You haven't been charged.",
  },
  payouts: {
    label: "Driver payouts",
    stops: "Nobody can send or retry driver payouts.",
    keepsGoing: "You can still prepare and save a payout run. Payouts already being sent will finish.",
    message: "Driver payouts are paused. No money was sent.",
  },
  bookings: {
    label: "New bookings",
    stops: "Customers can't submit or pay for a new campaign, and ops can't create a booking.",
    keepsGoing: "Booking links already sent can still be paid. Drafts, top-ups and campaigns already paid for carry on.",
    message: "We're not taking new campaigns for a short while. Your draft is saved, so please try again later.",
  },
  driver_signups: {
    label: "Driver sign-ups",
    stops: "New drivers can't use the public form or submit an application.",
    keepsGoing: "Drivers can still save their profile, and ops can still add a driver.",
    message: "We're not taking new driver applications for a short while. Please try again later.",
  },
}

/** Anyone with `flags` can stop these. Starting money again also needs the permission for that money. */
const RESUME_PERMISSION: Partial<Record<PauseKey, OpsPermission>> = { payments: "finances", payouts: "payouts" }

export function canResume(access: OpsAccess, key: PauseKey): boolean {
  const extra = RESUME_PERMISSION[key]
  return opsAllows(access, ["flags"]) && (!extra || opsAllows(access, [extra]))
}

export type PauseDto = {
  key: PauseKey
  paused: boolean
  /** Why, for staff only. */
  reason: string | null
  /** What the person who is refused reads. */
  message: string
  /** When the console starts asking whether this should still be paused. Nothing resumes by itself. */
  remind_at: string | null
  changed_by_email: string | null
  changed_at: string | null
}

/** Pauses share the platform_flags table; the prefix keeps them out of the flags list and the public config. */
export const pauseRowKey = (key: PauseKey) => `pause_${key}`

type PauseRow = {
  key: string
  enabled: boolean
  reason: string | null
  message: string | null
  remind_at: Date | null
  updated_by_email: string | null
  updated_at: Date
}

/** One entry per switch, whether or not it was ever used. */
export function toPauseDtos(rows: readonly PauseRow[]): PauseDto[] {
  const byKey = new Map(rows.map((row) => [row.key, row]))
  return PAUSE_KEYS.map((key) => {
    const row = byKey.get(pauseRowKey(key))
    const paused = row?.enabled ?? false
    return {
      key,
      paused,
      reason: paused ? (row?.reason ?? null) : null,
      message: (paused && row?.message) || PAUSE_COPY[key].message,
      remind_at: paused ? (row?.remind_at?.toISOString() ?? null) : null,
      changed_by_email: row?.updated_by_email ?? null,
      changed_at: row?.updated_at.toISOString() ?? null,
    }
  })
}

export const isPauseOverdue = (pause: Pick<PauseDto, "paused" | "remind_at">, now: Date = new Date()) =>
  pause.paused && pause.remind_at !== null && new Date(pause.remind_at) <= now

export const pauseUpdateSchema = z.discriminatedUnion("paused", [
  z.object({
    key: z.enum(PAUSE_KEYS),
    paused: z.literal(true),
    reason: z.string().trim().min(3, "Say why, so the team knows").max(300),
    message: z.string().trim().min(3, "Write what people will read").max(300),
    remindInHours: z.number().int().min(1).max(168).nullable().default(null),
  }),
  z.object({ key: z.enum(PAUSE_KEYS), paused: z.literal(false) }),
])
export type PauseUpdateInput = z.input<typeof pauseUpdateSchema>

/** When to ask whether it should still be paused, in hours from now. Values are text because both apps use them in a picker. */
export const PAUSE_REMINDERS = [
  { value: "none", label: "Don't remind us" },
  { value: "1", label: "In 1 hour" },
  { value: "4", label: "In 4 hours" },
  { value: "24", label: "Tomorrow at this time" },
  { value: "72", label: "In 3 days" },
]
