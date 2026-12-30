import { expect, it } from "vitest"

import { PLATFORM_FLAG_KEYS } from "./enums"
import { canResume, isPauseOverdue, PAUSE_KEYS, pauseRowKey, pauseUpdateSchema, toPauseDtos } from "./pauses"

it("keeps pauses out of the public flags", () => {
  for (const key of PAUSE_KEYS) expect(PLATFORM_FLAG_KEYS as readonly string[]).not.toContain(pauseRowKey(key))
})

it("lets anyone with flags pause, but asks for the money permission to resume money", () => {
  const flagsOnly = { role: "member", permissions: ["flags"] } as const
  expect(canResume(flagsOnly, "bookings")).toBe(true)
  expect(canResume(flagsOnly, "payments")).toBe(false)
  expect(canResume(flagsOnly, "payouts")).toBe(false)
  expect(canResume({ role: "member", permissions: ["flags", "payouts"] }, "payouts")).toBe(true)
  expect(canResume({ role: "member", permissions: ["payouts"] }, "payouts")).toBe(false)
  expect(canResume({ role: "admin", permissions: [] }, "payments")).toBe(true)
})

it("lists every switch, and forgets the reason once it is running again", () => {
  const row = {
    key: "pause_payouts", enabled: true, reason: "Checking an amount", message: "Back soon",
    remind_at: new Date("2026-12-30T12:00:00Z"), updated_by_email: "a@admobihq.com", updated_at: new Date("2026-12-30T10:00:00Z"),
  }
  const on = toPauseDtos([row])
  expect(on).toHaveLength(PAUSE_KEYS.length)
  expect(on.find((p) => p.key === "payouts")).toMatchObject({ paused: true, reason: "Checking an amount", message: "Back soon" })
  expect(on.find((p) => p.key === "payments")).toMatchObject({ paused: false, changed_at: null })
  expect(toPauseDtos([{ ...row, enabled: false }]).find((p) => p.key === "payouts")).toMatchObject({ paused: false, reason: null, remind_at: null })
})

it("goes overdue only after its reminder", () => {
  const pause = { paused: true, remind_at: "2026-12-30T12:00:00.000Z" }
  expect(isPauseOverdue(pause, new Date("2026-12-30T11:59:00Z"))).toBe(false)
  expect(isPauseOverdue(pause, new Date("2026-12-30T12:00:00Z"))).toBe(true)
  expect(isPauseOverdue({ ...pause, remind_at: null })).toBe(false)
})

it("needs a reason to pause, and nothing but the key to resume", () => {
  expect(pauseUpdateSchema.safeParse({ key: "payments", paused: true, reason: " ", message: "Back soon" }).success).toBe(false)
  expect(pauseUpdateSchema.safeParse({ key: "payments", paused: false }).success).toBe(true)
})
