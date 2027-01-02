import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { AccountRestrictionNotice } from "./account-controls"
import { blockedReason, gateCopy, isOpenPath, noticeRefusal, restrictionIn, watchAccount, type AccountWatcher } from "./account-gate"

const ban: AccountRestrictionNotice = { scope: "person", kind: "ban", message: "You broke our rules.", endsAt: null }
const refusal = (restriction: AccountRestrictionNotice) => ({ error: restriction.message, code: "account_restricted", restriction })

describe("watchAccount", () => {
  const read = vi.fn()
  const onLifted = vi.fn()
  const watchers: AccountWatcher[] = []
  const start = async () => {
    const watcher = watchAccount({ read, onLifted })
    watchers.push(watcher)
    await vi.advanceTimersByTimeAsync(0)
    return watcher
  }
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2027-01-02T09:00:00Z"))
    read.mockReset().mockResolvedValue({ restriction: null })
    onLifted.mockReset()
  })
  afterEach(() => {
    for (const w of watchers.splice(0)) w.stop()
    vi.useRealTimers()
  })

  it("locks nobody out when the status can't be read", async () => {
    read.mockRejectedValue(new Error("503"))
    const watcher = await start()
    expect(watcher.get()).toBeNull()
    expect(onLifted).not.toHaveBeenCalled()
  })

  it("shows a restriction, and opens again by itself when it's lifted", async () => {
    read.mockResolvedValue({ restriction: ban })
    const watcher = await start()
    const changed = vi.fn()
    watcher.subscribe(changed)
    expect(watcher.get()).toEqual(ban)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(changed).not.toHaveBeenCalled()
    read.mockResolvedValue({ restriction: null })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(watcher.get()).toBeNull()
    expect([changed.mock.calls.length, onLifted.mock.calls.length]).toEqual([1, 1])
    read.mockClear()
    await vi.advanceTimersByTimeAsync(600_000)
    expect(read).not.toHaveBeenCalled()
  })

  it("keeps a known restriction through a lost connection, but not past its end", async () => {
    read.mockResolvedValue({ restriction: { ...ban, kind: "suspend", endsAt: "2027-01-02T09:01:30Z" } })
    const watcher = await start()
    read.mockRejectedValue(new Error("offline"))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(watcher.get()).not.toBeNull()
    await vi.advanceTimersByTimeAsync(31_000)
    expect(watcher.get()).toBeNull()
  })

  it("believes a server that says restricted, even when this device's clock is past the end", async () => {
    const away: AccountRestrictionNotice = { ...ban, kind: "suspend", endsAt: "2027-01-02T08:00:00Z" }
    read.mockResolvedValue({ restriction: away })
    const watcher = await start()
    expect(watcher.get()).toEqual(away)
    // At the normal pace, not every second.
    await vi.advanceTimersByTimeAsync(59_000)
    expect(read).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(read).toHaveBeenCalledTimes(2)
    expect(watcher.get()).toEqual(away)
    expect(onLifted).not.toHaveBeenCalled()
    read.mockRejectedValue(new Error("offline"))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(watcher.get()).toBeNull()
  })

  it("believes a refusal the same way when the status can't be read", async () => {
    const watcher = await start()
    read.mockRejectedValue(new Error("503"))
    const away: AccountRestrictionNotice = { ...ban, kind: "suspend", endsAt: "2027-01-02T08:00:00Z" }
    noticeRefusal(refusal(away))
    await vi.advanceTimersByTimeAsync(0)
    expect(watcher.get()).toEqual(away)
  })

  it("asks why when another request is refused, and believes the status over the refusal", async () => {
    const watcher = await start()
    noticeRefusal({ error: "You don't have permission" })
    expect(read).toHaveBeenCalledTimes(1)
    noticeRefusal(refusal(ban))
    noticeRefusal(refusal(ban))
    await vi.advanceTimersByTimeAsync(0)
    expect(read).toHaveBeenCalledTimes(2)
    expect(watcher.get()).toBeNull()
    // The servers didn't agree, so it looks once more a little later.
    read.mockResolvedValue({ restriction: ban })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(watcher.get()).toEqual(ban)
    read.mockClear()
    for (let i = 0; i < 5; i++) noticeRefusal(refusal(ban))
    await vi.advanceTimersByTimeAsync(0)
    expect(read).not.toHaveBeenCalled()
  })

  it("uses the refusal when the status can't be read", async () => {
    const watcher = await start()
    read.mockRejectedValue(new Error("503"))
    noticeRefusal(refusal(ban))
    await vi.advanceTimersByTimeAsync(0)
    expect(watcher.get()).toEqual(ban)
  })

  it("reads again when the app comes back, unless it just did, and not at all once stopped", async () => {
    const watcher = await start()
    watcher.wake()
    expect(read).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(30_000)
    watcher.wake()
    expect(read).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(0)
    watcher.stop()
    noticeRefusal(refusal(ban))
    expect(read).toHaveBeenCalledTimes(2)
  })
})

it("tells a restriction from every other refusal", () => {
  expect(restrictionIn(refusal(ban))).toEqual(ban)
  for (const other of [null, undefined, "x", {}, { error: "Forbidden" }, { code: "account_restricted" }, { restriction: ban }]) expect(restrictionIn(other)).toBeNull()
})

it("says who is blocked and until when", () => {
  expect(gateCopy(ban, "customer")).toMatchObject({ title: "Your account is restricted", who: "Admobi has blocked your account." })
  const away = gateCopy({ ...ban, kind: "suspend", endsAt: "2027-01-04T21:00:00Z" }, "driver")
  expect(away.who).toMatch(/suspended your account\. You can use it again on .*5.*2027/)
  expect(away.keeps[0]).toContain("SOS always works")
  const org = { ...ban, scope: "org", kind: "suspend" } as const
  expect(gateCopy(org, "customer")).toMatchObject({ title: "Your organization is suspended", who: "Admobi has suspended your organization." })
  expect(blockedReason(org)).toBe("Your organization is suspended, so this is turned off for now.")
})

it("matches whole path segments", () => {
  expect(["/support", "/support/4", "/supporters", "/"].map((p) => isOpenPath(p, ["/support"]))).toEqual([true, true, false, false])
})
