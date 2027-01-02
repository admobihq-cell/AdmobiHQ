import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { AccountNoteDto, AccountRestrictionDto } from "./account-controls"
import {
  blockOf,
  confirmMatches,
  controlProblem,
  holdOf,
  isSignInServiceDown,
  lookAgain,
  NOTE_UNSEEN,
  pastRestrictionLine,
  restrictionFacts,
  restrictionLine,
  sawLift,
  sawNote,
  sawRestriction,
  sendControl,
} from "./account-control-ui"

const restriction = (over: Partial<AccountRestrictionDto> = {}): AccountRestrictionDto => ({
  id: 1, kind: "ban", reason: "Private", publicMessage: "No.", endsAt: null, active: true,
  createdByEmail: "ops@admobihq.com", createdAt: "2027-01-01T09:00:00Z", liftedAt: null, liftedByEmail: null, ...over,
})
const apiError = (status: number, body?: object) => Object.assign(new Error("x"), { status, body })

describe("sendControl", () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  const go = async (error: unknown, pages: (boolean | Error)[]) => {
    const send = vi.fn().mockRejectedValue(error)
    const read = vi.fn(async () => {
      const page = pages.shift()
      if (page instanceof Error) throw page
      return page
    })
    const result = sendControl({ send, read, seen: (page) => page === true })
    await vi.advanceTimersByTimeAsync(5_000)
    expect(send).toHaveBeenCalledTimes(1)
    return { outcome: await result, reads: read.mock.calls.length }
  }

  it("believes an answer, and never reads the page for one", async () => {
    expect(await sendControl({ send: async () => 7, read: vi.fn(), seen: () => false })).toEqual({ state: "done", value: 7 })
    for (const error of [apiError(409, { error: "They are already banned." }), apiError(502, { error: "Nothing was changed." })]) {
      expect(await go(error, [])).toEqual({ outcome: { state: "refused", error }, reads: 0 })
    }
  })

  it("looks at the page when no answer came back, and never says it failed without knowing", async () => {
    const lost = new TypeError("Failed to fetch")
    expect((await go(lost, [true])).outcome).toEqual({ state: "done", value: null })
    expect((await go(apiError(408), [false, true])).outcome).toEqual({ state: "done", value: null })
    expect((await go(apiError(502), [false, false])).outcome).toEqual({ state: "unseen" })
    expect((await go(apiError(500, { error: "x" }), [new Error("offline")])).outcome).toEqual({ state: "unknown" })
  })

  it("words each outcome", async () => {
    const say = (error: unknown) => (error as Error).message
    expect(controlProblem({ state: "done", value: null }, say)).toBeNull()
    expect(controlProblem({ state: "refused", error: new Error("No") }, say)).toBe("No")
    expect(controlProblem({ state: "unknown" }, say)).toContain("Check again")
    expect(controlProblem({ state: "unseen" }, say)).toContain("can't be saved twice")
    // The same words are saved again after two minutes.
    expect(controlProblem({ state: "unseen" }, say, NOTE_UNSEEN)).toBe(NOTE_UNSEEN)
    expect(NOTE_UNSEEN).not.toContain("can't be saved twice")
    const again = lookAgain(async () => 1, () => true)
    expect(await again).toEqual({ state: "done", value: null })
  })
})

it("knows when only Clerk was down", () => {
  expect(isSignInServiceDown(apiError(502, { error: "x", code: "sign_in_service_down" }))).toBe(true)
  for (const other of [apiError(502), new Error("x"), null]) expect(isSignInServiceDown(other)).toBe(false)
})

it("finds what changed on the page", () => {
  const before = { restrictions: [restriction({ id: 1, active: false })], notes: [] as AccountNoteDto[] }
  const ban = restriction({ id: 2 })
  const hold = restriction({ id: 3, kind: "payout_hold" })
  const after = { restrictions: [hold, ban, ...before.restrictions] }
  expect([blockOf(before), blockOf(after), holdOf(after)]).toEqual([null, ban, hold])
  expect([sawRestriction(before, "ban")(before), sawRestriction(before, "ban")(after), sawRestriction(after, "ban")(after)]).toEqual([false, true, false])
  expect([sawLift(2)(after), sawLift(2)(before)]).toEqual([false, true])
  const note = { id: 5, kind: "note" as const, body: "Called", authorEmail: "a@b.c", createdAt: "" }
  const saw = sawNote(before, { kind: "note", body: " Called " })
  expect([saw(before), saw({ notes: [note] }), sawNote({ notes: [note] }, note)({ notes: [note] })]).toEqual([false, true, false])
})

it("confirms like the API does", () => {
  expect([confirmMatches(" jane   DOE ", "Jane Doe"), confirmMatches("", ""), confirmMatches("Jane", "Jane Doe"), confirmMatches("user_1", "Jane", "user_1"), confirmMatches("user_1", "Jane")]).toEqual([true, false, false, true, false])
})

it("says what goes on regardless, and how a restriction stands", () => {
  expect(restrictionFacts("driver", "ban").keeps).toMatch(/SOS always works.*Payouts still go out/)
  expect(restrictionFacts("org", "suspend").keeps).toContain("Running campaigns keep running")
  expect(restrictionFacts("driver", "payout_hold").happens).toContain("They aren't told")
  expect(restrictionLine(restriction({ kind: "suspend", endsAt: "2027-01-04T21:00:00Z" }))).toMatch(/^Suspended until .*2027$/)
  expect(pastRestrictionLine(restriction({ active: false, liftedAt: "2027-01-02T09:00:00Z", liftedByEmail: "a@b.c" }))).toMatch(/^Lifted .* by a@b.c$/)
  expect(pastRestrictionLine(restriction({ kind: "suspend", active: false, endsAt: "2026-01-02T09:00:00Z" }))).toMatch(/^Ended /)
})
