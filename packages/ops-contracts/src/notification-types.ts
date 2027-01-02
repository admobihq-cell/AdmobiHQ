import { z } from "zod"

import type { AlertChannel } from "./ops-alerts"
import type { OutreachChannel } from "./outreach"

export const NOTIFICATION_AUDIENCES = ["customer", "driver"] as const
export type NotificationAudience = (typeof NOTIFICATION_AUDIENCES)[number]

/** What people can turn off. Everything else (payments, decisions, SOS, security and so on) is always on. */
export const OPTIONAL_NOTIFICATION_TYPES = [
  "campaign_updates",
  "campaign_feedback",
  "weekly_summary",
  "monthly_report",
  "campaign_reports",
  "win_back",
  "product_news",
  "holiday_greetings",
] as const
export type OptionalNotificationType = (typeof OPTIONAL_NOTIFICATION_TYPES)[number]

type OptionalNotification = {
  label: string
  about: string
  audiences: readonly NotificationAudience[]
  /** The ways it is ever sent, besides the inbox. The inbox keeps every message, whatever anyone chose. */
  channels: readonly AlertChannel[]
  onByDefault: boolean
}

export const OPTIONAL_NOTIFICATIONS: Record<OptionalNotificationType, OptionalNotification> = {
  campaign_updates: {
    label: "Campaign updates",
    about: "When a campaign starts, is about to end, or has ended.",
    audiences: ["customer"],
    channels: ["push", "email"],
    onByDefault: true,
  },
  campaign_feedback: {
    label: "Feedback requests",
    about: "A short question after a campaign ends.",
    audiences: ["customer"],
    channels: ["push", "email"],
    onByDefault: true,
  },
  weekly_summary: {
    label: "Weekly summary",
    about: "Every Monday, if something ran that week.",
    audiences: ["customer"],
    channels: ["email"],
    onByDefault: false,
  },
  monthly_report: {
    label: "Monthly report",
    about: "Your organization's month, with a PDF.",
    audiences: ["customer"],
    channels: ["email"],
    onByDefault: true,
  },
  campaign_reports: {
    label: "Campaign reports",
    about: "A report with a PDF after each campaign ends.",
    audiences: ["customer"],
    channels: ["email"],
    onByDefault: true,
  },
  win_back: {
    label: "Reminders to advertise again",
    about: "If you haven't run a campaign for a while.",
    audiences: ["customer"],
    channels: ["email"],
    onByDefault: true,
  },
  product_news: {
    label: "Product news and announcements",
    about: "New features and news from Admobi.",
    audiences: ["customer", "driver"],
    channels: ["push", "email"],
    onByDefault: true,
  },
  holiday_greetings: {
    label: "Holiday greetings",
    about: "A short greeting on well-known holidays.",
    audiences: ["customer", "driver"],
    channels: ["push", "email"],
    onByDefault: true,
  },
}

const isSendKind = (message: string): message is NotificationSendKind => Object.hasOwn(NOTIFICATION_SENDS, message)
const isOptional = (type: string): type is OptionalNotificationType => Object.hasOwn(OPTIONAL_NOTIFICATIONS, type)

/**
 * Whether to send this by phone or email. `message` is an optional type or a kind from NOTIFICATION_SENDS.
 * `choice` is what the person saved for the type that covers it (see `preferenceForSend`), if anything. Any other
 * message is always on, so a new one is never silently dropped.
 */
export function wantsNotification(message: string, channel: AlertChannel, choice: boolean | undefined): boolean {
  const type = isSendKind(message) ? preferenceForSend(message, channel) : message
  if (type === null || !isOptional(type)) return true
  const rule = OPTIONAL_NOTIFICATIONS[type]
  return rule.channels.includes(channel) && (choice ?? rule.onByDefault)
}

/** Null where it is never sent that way. */
export type NotificationPreferenceDto = { type: OptionalNotificationType; push: boolean | null; email: boolean | null }
export type NotificationPreferencesDto = { preferences: NotificationPreferenceDto[] }

export function toNotificationPreferences(
  audience: NotificationAudience,
  saved: readonly { type: string; channel: string; enabled: boolean }[],
): NotificationPreferenceDto[] {
  const value = (type: OptionalNotificationType, channel: AlertChannel) =>
    OPTIONAL_NOTIFICATIONS[type].channels.includes(channel)
      ? wantsNotification(type, channel, saved.find((s) => s.type === type && s.channel === channel)?.enabled)
      : null
  return OPTIONAL_NOTIFICATION_TYPES.filter((type) => OPTIONAL_NOTIFICATIONS[type].audiences.includes(audience)).map((type) => ({
    type,
    push: value(type, "push"),
    email: value(type, "email"),
  }))
}

/** One switch. Refuses an always-on type, one this audience never gets, and a way it is never sent. */
export const notificationPreferenceSchema = (audience: NotificationAudience) =>
  z
    .strictObject({ type: z.enum(OPTIONAL_NOTIFICATION_TYPES), channel: z.enum(["push", "email"]), enabled: z.boolean() })
    .refine(
      (v) => OPTIONAL_NOTIFICATIONS[v.type].audiences.includes(audience) && OPTIONAL_NOTIFICATIONS[v.type].channels.includes(v.channel),
      { message: "That setting doesn't exist" },
    )
export type NotificationPreferenceInput = z.infer<ReturnType<typeof notificationPreferenceSchema>>

/** What the unsubscribe page shows. Opening it changes nothing: only its button (a POST) does. */
export type UnsubscribeDto = {
  type: OptionalNotificationType
  label: string
  subscribed: boolean
  /** False while ops has the feature behind it off: settings has no switch for it then. */
  inSettings: boolean
}

/* ---- The send ledger (notification_sends) ---- */

export const NOTIFICATION_SEND_STATUSES = ["claimed", "sent", "failed", "skipped"] as const
export type NotificationSendStatus = (typeof NOTIFICATION_SEND_STATUSES)[number]

/** Every kind of message sent through the ledger, and the choice that governs it. Null: always on. */
export const NOTIFICATION_SENDS = {
  campaign_live: "campaign_updates",
  campaign_ending: "campaign_updates",
  /** Its email is also the campaign report: see `preferenceForSend`. */
  campaign_wrap_up: "campaign_updates",
  campaign_feedback: "campaign_feedback",
  campaign_artwork_closed: null,
  weekly_summary: "weekly_summary",
  monthly_report: "monthly_report",
  reengagement: "win_back",
  holiday_greeting: "holiday_greetings",
  advertiser_welcome: null,
  driver_welcome: null,
  driver_payout: null,
  role_changed: null,
  member_removed: null,
  ownership_transferred: null,
  /** Written by staff to one person or organization. */
  account_warning: null,
} as const satisfies Record<string, OptionalNotificationType | null>
export type NotificationSendKind = keyof typeof NOTIFICATION_SENDS

/** The wrap-up and the campaign report are one email, so that email follows "Campaign reports". */
export function preferenceForSend(kind: NotificationSendKind, channel: OutreachChannel): OptionalNotificationType | null {
  return kind === "campaign_wrap_up" && channel === "email" ? "campaign_reports" : NOTIFICATION_SENDS[kind]
}
