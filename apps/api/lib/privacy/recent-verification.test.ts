import { describe, expect, it } from "vitest"

import { isRecentlyVerified } from "./recent-verification"

describe("isRecentlyVerified", () => {
  it("passes a fresh first factor when there is no second", () => {
    expect(isRecentlyVerified([3, -1])).toBe(true)
    expect(isRecentlyVerified([10, -1])).toBe(false)
  })
  it("requires the second factor to be fresh when the user has one", () => {
    expect(isRecentlyVerified([2, 45])).toBe(false)
    expect(isRecentlyVerified([45, 2])).toBe(true)
  })
  it("fails closed on a missing or malformed claim", () => {
    expect(isRecentlyVerified(undefined)).toBe(false)
    expect(isRecentlyVerified([-1, -1])).toBe(false)
    expect(isRecentlyVerified(["1", 2])).toBe(false)
  })
})
