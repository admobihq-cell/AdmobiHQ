import { beforeEach, expect, it, vi } from "vitest"

import { readUnsubscribeToken, unsubscribeToken } from "./unsubscribe"

const who = { audience: "customer", clerkUserId: "user_1", type: "win_back" } as const
beforeEach(() => void vi.stubEnv("UNSUBSCRIBE_SECRET", "one"))

it("reads back what it signed", () => {
  expect(readUnsubscribeToken(unsubscribeToken(who)!)).toEqual(who)
})

it("refuses a changed token, a wrong signature and rubbish", () => {
  const [body, signature] = unsubscribeToken(who)!.split(".") as [string, string]
  const other = Buffer.from(JSON.stringify(["customer", "user_2", "win_back"])).toString("base64url")
  for (const bad of [`${other}.${signature}`, `${body}.${signature.slice(0, -2)}AA`, `${body}.`, body, "", ".", "a.b.c", `${body}.${signature}.x`]) {
    expect(readUnsubscribeToken(bad)).toBeNull()
  }
  vi.stubEnv("UNSUBSCRIBE_SECRET", "two")
  expect(readUnsubscribeToken(`${body}.${signature}`)).toBeNull()
})

it("makes and accepts nothing without a secret", () => {
  const token = unsubscribeToken(who)!
  vi.stubEnv("UNSUBSCRIBE_SECRET", "  ")
  expect(unsubscribeToken(who)).toBeNull()
  expect(readUnsubscribeToken(token)).toBeNull()
})
