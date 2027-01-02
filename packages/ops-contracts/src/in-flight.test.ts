import { describe, expect, it, vi } from "vitest"

import { createInFlightGuard, createSecondTapGuard } from "./in-flight"

describe("createInFlightGuard", () => {
  it("lets the first tap through and turns away a second one that arrives before the first finishes", () => {
    const guard = createInFlightGuard()
    expect(guard.tryStart()).toBe(true)
    expect(guard.tryStart()).toBe(false)
    expect(guard.tryStart()).toBe(false)
  })

  it("lets someone try again once the first attempt has finished, success or failure", () => {
    const guard = createInFlightGuard()
    expect(guard.tryStart()).toBe(true)
    guard.finish()
    expect(guard.tryStart()).toBe(true)
  })

  it("keeps separate guards independent", () => {
    const refund = createInFlightGuard()
    const record = createInFlightGuard()
    expect(refund.tryStart()).toBe(true)
    expect(record.tryStart()).toBe(true)
  })

  it("treats a stray finish as harmless", () => {
    const guard = createInFlightGuard()
    guard.finish()
    expect(guard.tryStart()).toBe(true)
  })
})

describe("createSecondTapGuard", () => {
  it("ignores taps until there has been a pause, and every ignored tap starts the wait again", () => {
    vi.useFakeTimers()
    try {
      const guard = createSecondTapGuard(500)
      expect(guard.ignore()).toBe(false)
      guard.opened()
      for (let i = 0; i < 4; i++) {
        vi.advanceTimersByTime(300)
        expect(guard.ignore()).toBe(true)
      }
      vi.advanceTimersByTime(500)
      expect(guard.ignore()).toBe(false)
      expect(guard.ignore()).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})
