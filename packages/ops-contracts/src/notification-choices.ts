import type { PlatformFlagKey } from "./enums"
import type { AlertChannel } from "./ops-alerts"
import {
  OPTIONAL_NOTIFICATIONS,
  type NotificationPreferenceDto,
  type NotificationPreferenceInput,
  type NotificationPreferencesDto,
  type OptionalNotificationType,
} from "./notification-types"

/** The notification choices in the four customer and driver apps. */

export const CHOICES_INTRO = {
  customer: "Choose what we send to your phone and email. Your inbox in the app keeps every message, apart from the ones we only send by email.",
  driver: "Choose what we send to your phone and email. Your inbox in the app keeps every message.",
} as const
export const ALWAYS_ON_NOTE = {
  customer: "Payments, refunds, campaign decisions, team access, support replies and security messages can't be turned off.",
  driver: "Payouts, SOS, your application, support replies and security messages can't be turned off.",
} as const

/** Nothing of that type is sent while its switch in ops is off, so the choice isn't shown either. */
const SENT_WITH: Record<OptionalNotificationType, PlatformFlagKey | null> = {
  campaign_updates: "lifecycle_messages",
  campaign_feedback: "lifecycle_messages",
  weekly_summary: "lifecycle_messages",
  monthly_report: "campaign_reports",
  campaign_reports: "campaign_reports",
  win_back: "lifecycle_messages",
  product_news: null,
  holiday_greetings: "holiday_greetings",
}

/** What is only ever emailed, like the weekly summary, has no inbox message either. */
export const isInInbox = (type: string): boolean =>
  Object.hasOwn(OPTIONAL_NOTIFICATIONS, type) && OPTIONAL_NOTIFICATIONS[type as OptionalNotificationType].channels.includes("push")

export type ChoiceRow = NotificationPreferenceDto & { label: string; about: string }

export function choiceRows(preferences: readonly NotificationPreferenceDto[], isOn: (flag: PlatformFlagKey) => boolean): ChoiceRow[] {
  return preferences.flatMap((p) => {
    // A newer API can send a type this version has no words for.
    if (!Object.hasOwn(OPTIONAL_NOTIFICATIONS, p.type)) return []
    const flag = SENT_WITH[p.type]
    if (flag && !isOn(flag)) return []
    const { label, about } = OPTIONAL_NOTIFICATIONS[p.type]
    return [{ ...p, label, about }]
  })
}

export type ChoicesState = {
  status: "loading" | "error" | "ready"
  /** With the switches as they were last pressed. */
  preferences: NotificationPreferenceDto[]
  problem: string | null
}

const keyOf = (c: { type: string; channel: AlertChannel }) => `${c.type}:${c.channel}`
const apply = (preferences: NotificationPreferenceDto[], c: NotificationPreferenceInput) =>
  preferences.map((p) => (p.type === c.type ? { ...p, [c.channel]: c.enabled } : p))

/**
 * Loads the choices and saves each switch as it's pressed. Changes go out one at a time and the last press of a switch
 * wins, so fast presses can't leave it showing something that wasn't saved. `request` without a change reads them.
 */
export function createNotificationChoices(request: (change?: NotificationPreferenceInput) => Promise<NotificationPreferencesDto>) {
  let status: ChoicesState["status"] = "loading"
  let saved: NotificationPreferenceDto[] = []
  let failed: NotificationPreferenceInput | null = null
  let saving = false
  /** Pressed, not saved yet. */
  const wanted = new Map<string, NotificationPreferenceInput>()
  const listeners = new Set<() => void>()
  let state: ChoicesState = { status, preferences: saved, problem: null }

  function emit() {
    state = {
      status,
      preferences: [...wanted.values()].reduce(apply, saved),
      problem:
        failed &&
        `We couldn't save "${OPTIONAL_NOTIFICATIONS[failed.type].label}" for ${failed.channel === "push" ? "phone alerts" : "emails"}, so it's back to how it was. Try again.`,
    }
    for (const listener of listeners) listener()
  }

  async function saveWaiting() {
    if (saving) return
    saving = true
    for (let change = wanted.values().next().value; change; change = wanted.values().next().value) {
      const key = keyOf(change)
      const ok = await request(change).then(
        () => true,
        () => false,
      )
      if (ok) saved = apply(saved, change)
      // Pressed again meanwhile: that press is sent next.
      const again = wanted.get(key) !== change
      if (!again) wanted.delete(key)
      if (!ok && !again) {
        failed = change
        emit()
        // The answer may be all that was lost, so look at what it is now.
        const now = await request().catch(() => null)
        if (now) {
          saved = now.preferences
          if (saved.find((p) => p.type === change.type)?.[change.channel] === change.enabled) failed = null
        }
      }
      emit()
    }
    saving = false
  }

  return {
    get: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    load: async () => {
      status = "loading"
      emit()
      try {
        saved = (await request()).preferences
        status = "ready"
      } catch {
        status = "error"
      }
      emit()
    },
    set: (change: NotificationPreferenceInput) => {
      failed = null
      wanted.set(keyOf(change), change)
      emit()
      void saveWaiting()
    },
  }
}
