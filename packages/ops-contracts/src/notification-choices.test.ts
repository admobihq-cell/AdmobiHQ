import { describe, expect, it } from "vitest"

import { choiceRows, createNotificationChoices, isInInbox } from "./notification-choices"
import { toNotificationPreferences, type NotificationPreferenceInput, type NotificationPreferencesDto } from "./notification-types"

const ALL_ON = () => true

describe("choiceRows", () => {
  it("starts with the weekly summary off and has no phone switch for it", () => {
    const row = choiceRows(toNotificationPreferences("customer", []), ALL_ON).find((r) => r.type === "weekly_summary")
    expect(row).toMatchObject({ label: "Weekly summary", push: null, email: false })
  })

  it("hides what ops hasn't switched on yet, and always keeps product news", () => {
    const prefs = toNotificationPreferences("customer", [])
    expect(choiceRows(prefs, () => false).map((r) => r.type)).toEqual(["product_news"])
    expect(choiceRows(prefs, (f) => f === "campaign_reports").map((r) => r.type)).toEqual(["monthly_report", "campaign_reports", "product_news"])
    expect(choiceRows(toNotificationPreferences("driver", []), ALL_ON).map((r) => r.type)).toEqual(["product_news", "holiday_greetings"])
  })

  it("leaves out a type this app version doesn't know", () => {
    expect(choiceRows([{ type: "later" as never, push: true, email: true }], ALL_ON)).toEqual([])
  })
})

it("only promises an inbox copy of what has one", () => {
  expect(["campaign_updates", "product_news"].map(isInInbox)).toEqual([true, true])
  expect(["weekly_summary", "win_back", "monthly_report", "campaign_reports", "later"].some(isInInbox)).toBe(false)
})

/** An API whose answers are let through one at a time. */
function fakeApi() {
  let saved: { type: string; channel: string; enabled: boolean }[] = []
  const calls: { change?: NotificationPreferenceInput; answer: (how?: "ok" | "refused" | "lost") => void }[] = []
  const dto = (): NotificationPreferencesDto => ({ preferences: toNotificationPreferences("customer", saved) })
  const request = (change?: NotificationPreferenceInput) =>
    new Promise<NotificationPreferencesDto>((resolve, reject) => {
      calls.push({
        change,
        answer: (how = "ok") => {
          if (how !== "refused" && change) saved = [...saved.filter((s) => s.type !== change.type || s.channel !== change.channel), change]
          if (how === "ok") resolve(dto())
          else reject(new Error("no"))
        },
      })
    })
  return { calls, request }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

async function ready() {
  const api = fakeApi()
  const store = createNotificationChoices(api.request)
  void store.load()
  api.calls[0]!.answer()
  await settle()
  const value = (type: string, channel: "push" | "email") => store.get().preferences.find((p) => p.type === type)![channel]
  return { api, store, value }
}

describe("createNotificationChoices", () => {
  it("moves the switch at once and sends one change", async () => {
    const { api, store, value } = await ready()
    store.set({ type: "weekly_summary", channel: "email", enabled: true })
    expect(value("weekly_summary", "email")).toBe(true)
    expect(api.calls[1]!.change).toEqual({ type: "weekly_summary", channel: "email", enabled: true })
    api.calls[1]!.answer()
    await settle()
    expect(value("weekly_summary", "email")).toBe(true)
    expect(api.calls).toHaveLength(2)
    expect(store.get().problem).toBeNull()
  })

  it("goes back and says so when it isn't saved", async () => {
    const { api, store, value } = await ready()
    store.set({ type: "campaign_updates", channel: "push", enabled: false })
    api.calls[1]!.answer("refused")
    await settle()
    expect(value("campaign_updates", "push")).toBe(true)
    expect(store.get().problem).toBe('We couldn\'t save "Campaign updates" for phone alerts, so it\'s back to how it was. Try again.')
    // It reads again, and the truth is the same.
    api.calls[2]!.answer()
    await settle()
    expect(value("campaign_updates", "push")).toBe(true)
    expect(store.get().problem).not.toBeNull()
  })

  it("shows it as saved, without a problem, when only the answer was lost", async () => {
    const { api, store, value } = await ready()
    store.set({ type: "campaign_updates", channel: "email", enabled: false })
    api.calls[1]!.answer("lost")
    await settle()
    api.calls[2]!.answer()
    await settle()
    expect(value("campaign_updates", "email")).toBe(false)
    expect(store.get().problem).toBeNull()
  })

  it("keeps the last of two fast presses, and saves one at a time", async () => {
    const { api, store, value } = await ready()
    store.set({ type: "win_back", channel: "email", enabled: false })
    store.set({ type: "win_back", channel: "email", enabled: true })
    expect(value("win_back", "email")).toBe(true)
    expect(api.calls).toHaveLength(2)
    api.calls[1]!.answer()
    await settle()
    expect(api.calls[2]!.change).toMatchObject({ enabled: true })
    api.calls[2]!.answer()
    await settle()
    expect(value("win_back", "email")).toBe(true)
    expect(api.calls).toHaveLength(3)
  })

  it("doesn't let the answer for one switch undo another that is waiting", async () => {
    const { api, store, value } = await ready()
    store.set({ type: "win_back", channel: "email", enabled: false })
    store.set({ type: "product_news", channel: "push", enabled: false })
    api.calls[1]!.answer()
    await settle()
    expect(value("product_news", "push")).toBe(false)
    api.calls[2]!.answer("refused")
    await settle()
    expect(value("win_back", "email")).toBe(false)
    expect(value("product_news", "push")).toBe(true)
  })

  it("says when nothing could be loaded, and loads again", async () => {
    const api = fakeApi()
    const store = createNotificationChoices(api.request)
    void store.load()
    api.calls[0]!.answer("refused")
    await settle()
    expect(store.get().status).toBe("error")
    void store.load()
    expect(store.get().status).toBe("loading")
    api.calls[1]!.answer()
    await settle()
    expect(store.get().status).toBe("ready")
  })
})
