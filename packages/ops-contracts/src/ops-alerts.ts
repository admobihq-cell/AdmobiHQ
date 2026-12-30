import { z } from "zod"

import type { OpsPermission } from "./enums"
import { opsAllows, type OpsAccess } from "./ops-access"

/** Everything ops staff are alerted about, in the order My alerts lists it. */
export const OPS_ALERT_TYPES = [
  "safety",
  "finance",
  "campaign_submission",
  "driver_application",
  "campaign",
  "fleet",
  "driver",
  "support",
  "waitlist",
  "media-kit",
] as const
export type OpsAlertType = (typeof OPS_ALERT_TYPES)[number]

export const ALERT_CHANNELS = ["push", "email"] as const
export type AlertChannel = (typeof ALERT_CHANNELS)[number]

type Alert = {
  label: string
  about: string
  /** Null: this alert is never sent that way. Otherwise who may get it, or "everyone". */
  push: OpsPermission | "everyone" | null
  email: OpsPermission | null
}

/** The permission is the one for the screen an alert opens. An SOS is an emergency, so every phone rings. */
export const OPS_ALERTS: Record<OpsAlertType, Alert> = {
  safety: { label: "SOS", about: "A driver asks for help.", push: "everyone", email: "safety" },
  finance: { label: "Payments and payouts", about: "Money received, failed payouts, refunds and disputes.", push: "finances", email: "finances" },
  campaign_submission: { label: "Campaign ready for review", about: "A customer submits a campaign, or a booking needs chasing.", push: "campaigns", email: "campaigns" },
  driver_application: { label: "Driver application", about: "A driver sends their documents for review.", push: null, email: "driver_applications" },
  campaign: { label: "Campaign brief", about: "Someone fills in the campaign form on the website.", push: "leads", email: "leads" },
  fleet: { label: "Fleet partner", about: "A fleet applies to work with us.", push: "fleet", email: "fleet" },
  driver: { label: "Driver lead", about: "A driver signs up on the website.", push: "drivers", email: "drivers" },
  support: { label: "Support case", about: "A customer or driver asks for help.", push: "support", email: "support" },
  waitlist: { label: "Waitlist", about: "Someone joins the waitlist.", push: "waitlist", email: null },
  "media-kit": { label: "Media kit", about: "Someone asks for the media kit.", push: "media_kit", email: null },
}

/** An SOS always reaches phones, whatever anyone chose. */
export const isAlwaysOn = (type: OpsAlertType, channel: AlertChannel) => type === "safety" && channel === "push"

/** Whether this person's role lets them get this alert this way at all. */
export function mayGetAlert(access: OpsAccess, type: OpsAlertType, channel: AlertChannel): boolean {
  const rule = OPS_ALERTS[type][channel]
  return rule !== null && (rule === "everyone" || opsAllows(access, [rule]))
}

/** `choice` is what they saved, if anything. By default phones are on, and email is on for admins only. */
export function wantsAlert(access: Pick<OpsAccess, "role">, type: OpsAlertType, channel: AlertChannel, choice: boolean | undefined): boolean {
  if (isAlwaysOn(type, channel)) return true
  return choice ?? (channel === "push" || access.role === "admin")
}

/** Null where the channel doesn't exist for this alert, or their role doesn't allow it. */
export type MyAlertDto = { type: OpsAlertType; push: boolean | null; email: boolean | null }
export type MyAlertsDto = { alerts: MyAlertDto[]; email: string; /** Phones signed in to the ops app. */ phones: number }

export function toMyAlerts(access: OpsAccess, saved: readonly { type: string; channel: string; enabled: boolean }[]): MyAlertDto[] {
  const value = (type: OpsAlertType, channel: AlertChannel) =>
    mayGetAlert(access, type, channel)
      ? wantsAlert(access, type, channel, saved.find((s) => s.type === type && s.channel === channel)?.enabled)
      : null
  return OPS_ALERT_TYPES.map((type) => ({ type, push: value(type, "push"), email: value(type, "email") })).filter(
    (alert) => alert.push !== null || alert.email !== null,
  )
}

export const alertPreferenceSchema = z
  .object({ type: z.enum(OPS_ALERT_TYPES), channel: z.enum(ALERT_CHANNELS), enabled: z.boolean() })
  .refine((v) => v.enabled || !isAlwaysOn(v.type, v.channel), { message: "SOS alerts on phones can't be turned off" })
export type AlertPreferenceInput = z.infer<typeof alertPreferenceSchema>

export const alertTestSchema = z.object({ channel: z.enum(ALERT_CHANNELS) })
