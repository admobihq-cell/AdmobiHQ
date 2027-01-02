import { outcomeUnknown } from "./campaign-change-format"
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
export const SENT_WITH: Record<OptionalNotificationType, PlatformFlagKey | null> = {
  campaign_updates: "lifecycle_messages",
  campaign_feedback: "lifecycle_messages",
  weekly_summary: "lifecycle_messages",
  monthly_report: "campaign_reports",
  campaign_reports: "campaign_reports",
  win_back: "lifecycle_messages",
  product_news: null,
  holiday_greetings: "holiday_greetings",
}

/**
 * Whether a message is in the inbox too. Ops chooses where product news and greetings go, so those are only sometimes.
 * What is only ever emailed, like the weekly summary, never is.
 */
export function inboxCopy(type: string): "always" | "sometimes" | "never" {
  if (type === "product_news" || type === "holiday_greetings") return "sometimes"
  if (!Object.hasOwn(OPTIONAL_NOTIFICATIONS, type)) return "never"
  return OPTIONAL_NOTIFICATIONS[type as OptionalNotificationType].channels.includes("push") ? "always" : "never"
}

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
  /** What wasn't saved. */
  problem: string | null
  /** What may or may not be saved: the answer was lost, and so was the check after it. */
  unsure: string | null
  checking: boolean
}

const keyOf = (c: { type: string; channel: AlertChannel }) => `${c.type}:${c.channel}`
const apply = (preferences: NotificationPreferenceDto[], c: NotificationPreferenceInput) =>
  preferences.map((p) => (p.type === c.type ? { ...p, [c.channel]: c.enabled } : p))
/** "a", "a and b", "a, b and c". Phones have no Intl.ListFormat. */
const names = (changes: NotificationPreferenceInput[]) =>
  changes
    .map((c) => `"${OPTIONAL_NOTIFICATIONS[c.type].label}" for ${c.channel === "push" ? "phone alerts" : "emails"}`)
    .join(", ")
    .replace(/, (?=[^,]*$)/, " and ")

/**
 * Loads the choices and saves each switch as it's pressed. Changes go out one at a time and the last press of a switch
 * wins, so fast presses can't leave it showing something that wasn't saved. `request` without a change reads them.
 */
export function createNotificationChoices(request: (change?: NotificationPreferenceInput) => Promise<NotificationPreferencesDto>) {
  let status: ChoicesState["status"] = "loading"
  let saved: NotificationPreferenceDto[] = []
  /** Goes up with each save and each answer, so an answer that was asked for earlier can't replace what came after. */
  let version = 0
  let saving = false
  let checking = false
  /** Pressed, and we don't know the outcome yet. */
  const wanted = new Map<string, NotificationPreferenceInput>()
  const unsaved = new Map<string, NotificationPreferenceInput>()
  const unsure = new Map<string, NotificationPreferenceInput>()
  const listeners = new Set<() => void>()
  let state: ChoicesState = { status, preferences: saved, problem: null, unsure: null, checking }

  function emit() {
    const failed = [...unsaved.values()]
    const unknown = [...unsure.values()]
    state = {
      status,
      preferences: [...unknown, ...wanted.values()].reduce(apply, saved),
      problem: failed.length
        ? `We couldn't save ${names(failed)}, so ${failed.length === 1 ? "it's back to how it was" : "they're back to how they were"}. Try again.`
        : null,
      unsure: unknown.length ? `We don't know if ${names(unknown)} ${unknown.length === 1 ? "was" : "were"} saved.` : null,
      checking,
    }
    for (const listener of listeners) listener()
  }

  /** Every answer has all the choices, so it also settles what we weren't sure about. */
  function take(answer: NotificationPreferencesDto) {
    version += 1
    saved = answer.preferences
    for (const [key, change] of unsure) {
      if (saved.find((p) => p.type === change.type)?.[change.channel] !== change.enabled) unsaved.set(key, change)
    }
    unsure.clear()
  }

  async function read(): Promise<boolean> {
    const before = version
    try {
      const answer = await request()
      if (version === before) take(answer)
      return true
    } catch {
      return false
    }
  }

  async function saveWaiting() {
    if (saving) return
    saving = true
    for (let change = wanted.values().next().value; change; change = wanted.values().next().value) {
      const key = keyOf(change)
      const pressedAgain = () => wanted.get(key) !== change
      version += 1
      try {
        take(await request(change))
      } catch (error) {
        // Pressed again meanwhile: that press is sent next, and its answer settles this one.
        if (!pressedAgain()) {
          if (outcomeUnknown(error)) {
            unsure.set(key, change)
            await read()
          } else unsaved.set(key, change)
        }
      }
      if (pressedAgain()) {
        unsaved.delete(key)
        unsure.delete(key)
      } else wanted.delete(key)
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
      status = (await read()) ? "ready" : "error"
      emit()
    },
    checkAgain: async () => {
      if (checking) return
      checking = true
      emit()
      await read()
      checking = false
      emit()
    },
    set: (change: NotificationPreferenceInput) => {
      const key = keyOf(change)
      // While others are still being saved, what already failed stays named.
      if (!saving) unsaved.clear()
      unsaved.delete(key)
      unsure.delete(key)
      wanted.set(key, change)
      emit()
      void saveWaiting()
    },
  }
}
