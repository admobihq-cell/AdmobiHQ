import { describe, expect, it } from "vitest"

import { choiceRows, createNotificationChoices, inboxCopy } from "./notification-choices"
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

it("only promises an inbox copy of what always has one", () => {
  expect(["campaign_updates", "campaign_feedback"].map(inboxCopy)).toEqual(["always", "always"])
  // Ops chooses where an announcement goes, and it can be email only.
  expect(["product_news", "holiday_greetings"].map(inboxCopy)).toEqual(["sometimes", "sometimes"])
  expect(["weekly_summary", "win_back", "monthly_report", "campaign_reports", "later"].map(inboxCopy)).toEqual(Array(5).fill("never"))
})

/** An API whose answers are let through one at a time. "lost" saves it, but the answer never comes back. */
function fakeApi() {
  let saved: { type: string; channel: string; enabled: boolean }[] = []
  const calls: { change?: NotificationPreferenceInput; answer: (how?: "ok" | "refused" | "lost" | "offline") => void }[] = []
  const dto = (): NotificationPreferencesDto => ({ preferences: toNotificationPreferences("customer", saved) })
  const save = (change: NotificationPreferenceInput) => {
    saved = [...saved.filter((s) => s.type !== change.type || s.channel !== change.channel), change]
  }
  const request = (change?: NotificationPreferenceInput) =>
    new Promise<NotificationPreferencesDto>((resolve, reject) => {
      calls.push({
        change,
        answer: (how = "ok") => {
          if (change && (how === "ok" || how === "lost")) save(change)
          if (how === "ok") resolve(dto())
          else if (how === "refused") reject(Object.assign(new Error("no"), { status: 400 }))
          else reject(new TypeError("Failed to fetch"))
        },
      })
    })
  return { calls, request, save }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

async function ready() {
  const api = fakeApi()
  const store = createNotificationChoices(api.request)
  void store.load()
  api.calls[0]!.answer()
  await settle()
  const value = (type: string, channel: "push" | "email") => store.get().preferences.find((p) => p.type === type)![channel]
  const answer = async (n: number, how?: "ok" | "refused" | "lost" | "offline") => {
    api.calls[n]!.answer(how)
    await settle()
  }
  return { api, store, value, answer }
}

describe("createNotificationChoices", () => {
  it("moves the switch at once and sends one change", async () => {
    const { api, store, value, answer } = await ready()
    store.set({ type: "weekly_summary", channel: "email", enabled: true })
    expect(value("weekly_summary", "email")).toBe(true)
    expect(api.calls[1]!.change).toEqual({ type: "weekly_summary", channel: "email", enabled: true })
    await answer(1)
    expect(value("weekly_summary", "email")).toBe(true)
    expect(api.calls).toHaveLength(2)
    expect(store.get()).toMatchObject({ problem: null, unsure: null })
  })

  it("goes back and says so when it was refused", async () => {
    const { api, store, value, answer } = await ready()
    store.set({ type: "campaign_updates", channel: "push", enabled: false })
    await answer(1, "refused")
    expect(value("campaign_updates", "push")).toBe(true)
    expect(store.get().problem).toBe('We couldn\'t save "Campaign updates" for phone alerts, so it\'s back to how it was. Try again.')
    expect(api.calls).toHaveLength(2)
  })

  it("reads again after a lost answer before it says anything", async () => {
    const { store, value, answer } = await ready()
    store.set({ type: "campaign_updates", channel: "email", enabled: false })
    await answer(1, "lost")
    expect(value("campaign_updates", "email")).toBe(false)
    expect(store.get()).toMatchObject({ problem: null, unsure: null })
    await answer(2)
    expect(value("campaign_updates", "email")).toBe(false)
    expect(store.get()).toMatchObject({ problem: null, unsure: null })
  })

  it("goes back when the fresh answer shows it wasn't saved", async () => {
    const { store, value, answer } = await ready()
    store.set({ type: "campaign_updates", channel: "email", enabled: false })
    await answer(1, "offline")
    await answer(2)
    expect(value("campaign_updates", "email")).toBe(true)
    expect(store.get().problem).toMatch(/^We couldn't save "Campaign updates" for emails/)
  })

  it("says it doesn't know when the save is lost and reading fails too, until a check", async () => {
    const { api, store, value, answer } = await ready()
    store.set({ type: "campaign_updates", channel: "email", enabled: false })
    await answer(1, "lost")
    await answer(2, "offline")
    expect(store.get()).toMatchObject({ problem: null, unsure: 'We don\'t know if "Campaign updates" for emails was saved.', checking: false })
    expect(value("campaign_updates", "email")).toBe(false)

    void store.checkAgain()
    void store.checkAgain()
    expect(store.get().checking).toBe(true)
    expect(api.calls).toHaveLength(4)
    await answer(3, "offline")
    expect(store.get()).toMatchObject({ checking: false, unsure: expect.stringMatching(/don't know/) })
    void store.checkAgain()
    await answer(4)
    expect(store.get()).toMatchObject({ problem: null, unsure: null })
    expect(value("campaign_updates", "email")).toBe(false)
  })

  it("settles an unknown one from the next full answer, or from pressing it again", async () => {
    const { store, value, answer } = await ready()
    store.set({ type: "win_back", channel: "email", enabled: false })
    await answer(1, "offline")
    await answer(2, "offline")
    store.set({ type: "product_news", channel: "push", enabled: false })
    await answer(3)
    expect(store.get().unsure).toBeNull()
    expect(store.get().problem).toMatch(/"Reminders to advertise again" for emails/)
    expect(value("win_back", "email")).toBe(true)
    store.set({ type: "win_back", channel: "email", enabled: false })
    await answer(4)
    expect(store.get()).toMatchObject({ problem: null, unsure: null })
  })

  it("names every choice that wasn't saved", async () => {
    const { store, answer } = await ready()
    store.set({ type: "win_back", channel: "email", enabled: false })
    store.set({ type: "product_news", channel: "push", enabled: false })
    store.set({ type: "product_news", channel: "email", enabled: false })
    await answer(1, "refused")
    await answer(2, "refused")
    await answer(3)
    expect(store.get().problem).toBe(
      'We couldn\'t save "Reminders to advertise again" for emails and "Product news and announcements" for phone alerts, so they\'re back to how they were. Try again.',
    )
  })

  it("keeps the last of two fast presses, and saves one at a time", async () => {
    const { api, store, value, answer } = await ready()
    store.set({ type: "win_back", channel: "email", enabled: false })
    store.set({ type: "win_back", channel: "email", enabled: true })
    expect(value("win_back", "email")).toBe(true)
    expect(api.calls).toHaveLength(2)
    await answer(1)
    expect(value("win_back", "email")).toBe(true)
    expect(api.calls[2]!.change).toMatchObject({ enabled: true })
    await answer(2)
    expect(value("win_back", "email")).toBe(true)
    expect(api.calls).toHaveLength(3)
  })

  it("doesn't let the answer for one switch undo another that is waiting", async () => {
    const { store, value, answer } = await ready()
    store.set({ type: "win_back", channel: "email", enabled: false })
    store.set({ type: "product_news", channel: "push", enabled: false })
    await answer(1)
    expect(value("product_news", "push")).toBe(false)
    await answer(2, "refused")
    expect(value("win_back", "email")).toBe(false)
    expect(value("product_news", "push")).toBe(true)
  })

  it("shows what was changed somewhere else, from the full answer", async () => {
    const { api, store, value, answer } = await ready()
    api.save({ type: "holiday_greetings", channel: "email", enabled: false })
    store.set({ type: "win_back", channel: "email", enabled: false })
    await answer(1)
    expect(value("holiday_greetings", "email")).toBe(false)
  })

  it("says when nothing could be loaded, and loads again", async () => {
    const api = fakeApi()
    const store = createNotificationChoices(api.request)
    void store.load()
    api.calls[0]!.answer("offline")
    await settle()
    expect(store.get().status).toBe("error")
    void store.load()
    expect(store.get().status).toBe("loading")
    api.calls[1]!.answer()
    await settle()
    expect(store.get().status).toBe("ready")
  })
})
