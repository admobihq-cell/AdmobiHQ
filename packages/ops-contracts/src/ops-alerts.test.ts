import { expect, it } from "vitest"

import { alertPreferenceSchema, toMyAlerts } from "./ops-alerts"

const member = { role: "member", permissions: ["finances"] } as const
const find = (list: ReturnType<typeof toMyAlerts>, type: string) => list.find((a) => a.type === type)

it("shows only what the role allows, with phones on and email off for a member", () => {
  const mine = toMyAlerts(member, [])
  expect(mine).toEqual([
    { type: "safety", push: true, email: null },
    { type: "finance", push: true, email: false },
  ])
})

it("turns email on for admins, and has no switch where an alert isn't sent that way", () => {
  const mine = toMyAlerts({ role: "admin", permissions: [] }, [])
  expect(find(mine, "driver_application")).toEqual({ type: "driver_application", push: null, email: true })
  expect(find(mine, "waitlist")).toEqual({ type: "waitlist", push: true, email: null })
})

it("follows a saved choice, except SOS on phones", () => {
  const mine = toMyAlerts(member, [
    { type: "finance", channel: "push", enabled: false },
    { type: "finance", channel: "email", enabled: true },
    { type: "safety", channel: "push", enabled: false },
  ])
  expect(find(mine, "finance")).toMatchObject({ push: false, email: true })
  expect(find(mine, "safety")).toMatchObject({ push: true })
  expect(alertPreferenceSchema.safeParse({ type: "safety", channel: "push", enabled: false }).success).toBe(false)
})
