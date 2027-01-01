import { afterEach, beforeEach, expect, it, vi } from "vitest"

const findMany = vi.hoisted(() => vi.fn())
const members = vi.hoisted(() => vi.fn())
vi.mock("@/lib/prisma", () => ({ prisma: { accountRestriction: { findMany }, advertiserMember: { findMany: members } } }))

import { AccountRestrictedError, assertOrgMayAct, forgetRestrictions, payoutsHeld, restrictedResponse, restrictedUserIds, restrictionFor } from "./restrictions"

const row = (subject_type: string, subject_id: string, kind: string, ends_at: Date | null = null, public_message: string | null = "Why") => ({
  subject_type, subject_id, kind, ends_at, public_message, lifted_at: null,
})

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2027-01-10T09:00:00Z") })
  vi.clearAllMocks()
  forgetRestrictions()
  members.mockResolvedValue([])
})
afterEach(() => void vi.useRealTimers())

it("ends a suspension on time, even from the cache", async () => {
  findMany.mockResolvedValue([row("customer", "u1", "suspend", new Date("2027-01-10T09:00:30Z"))])
  expect(await restrictionFor("customer", "u1")).toMatchObject({ scope: "person", kind: "suspend", message: "Why" })
  vi.advanceTimersByTime(31_000)
  expect(await restrictionFor("customer", "u1")).toBeNull()
  expect(findMany).toHaveBeenCalledTimes(1)
})

it("reads the database once a minute for any number of people", async () => {
  findMany.mockResolvedValue([])
  await Promise.all([restrictionFor("customer", "u1"), restrictionFor("driver", "u2")])
  expect(findMany).toHaveBeenCalledTimes(1)
  findMany.mockResolvedValue([row("driver", "u2", "ban")])
  expect(await restrictionFor("driver", "u2")).toBeNull()
  vi.advanceTimersByTime(60_001)
  expect(await restrictionFor("driver", "u2")).toMatchObject({ kind: "ban" })
  forgetRestrictions()
  await restrictionFor("driver", "u2")
  expect(findMany).toHaveBeenCalledTimes(3)
})

it("doesn't remember a failed read", async () => {
  findMany.mockRejectedValueOnce(new Error("db down"))
  await expect(restrictionFor("customer", "u1")).rejects.toThrow("db down")
  findMany.mockResolvedValue([row("customer", "u1", "ban")])
  expect(await restrictionFor("customer", "u1")).not.toBeNull()
})

it("keeps customers, drivers and organizations apart, and a ban above a suspension", async () => {
  findMany.mockResolvedValue([row("driver", "u1", "suspend", new Date("2027-02-01")), row("driver", "u1", "ban"), row("org", "7", "suspend", null, null)])
  expect(await restrictionFor("customer", "u1")).toBeNull()
  expect(await restrictionFor("driver", "u1")).toMatchObject({ kind: "ban", endsAt: null })
  expect(await restrictionFor("org", 7)).toMatchObject({ scope: "org", message: expect.stringContaining("support") })
})

it("shows the suspension that ends last, and one with no end above all", async () => {
  findMany.mockResolvedValue([row("driver", "u1", "suspend", new Date("2027-02-01")), row("driver", "u1", "suspend", new Date("2027-03-01"))])
  expect((await restrictionFor("driver", "u1"))?.endsAt).toBe("2027-03-01T00:00:00.000Z")
  forgetRestrictions()
  findMany.mockResolvedValue([row("org", "7", "suspend", new Date("2027-02-01")), row("org", "7", "suspend")])
  expect((await restrictionFor("org", 7))?.endsAt).toBeNull()
})

it("a payout hold stops payouts and nothing else", async () => {
  findMany.mockResolvedValue([row("driver", "u1", "payout_hold", null, null), row("driver", "u2", "ban")])
  expect(await restrictionFor("driver", "u1")).toBeNull()
  expect(await restrictedUserIds("driver")).toEqual(new Set(["u2"]))
  expect(await payoutsHeld(["u1", "u2", "u3"])).toEqual(new Set(["u1"]))
})

it("reads inside the transaction it is given, and keeps that out of the cache", async () => {
  findMany.mockResolvedValue([])
  const inTx = vi.fn().mockResolvedValue([row("org", "7", "suspend"), row("driver", "u1", "payout_hold")])
  const tx = { accountRestriction: { findMany: inTx } } as unknown as Parameters<typeof assertOrgMayAct>[1]
  await expect(assertOrgMayAct(7, tx)).rejects.toBeInstanceOf(AccountRestrictedError)
  expect(await payoutsHeld(["u1"], tx)).toEqual(new Set(["u1"]))
  expect([inTx.mock.calls.length, findMany.mock.calls.length]).toEqual([2, 0])
  expect(await restrictionFor("org", 7)).toBeNull()
})

it("stops a suspended organization straight away, not after the cache runs out", async () => {
  findMany.mockResolvedValue([])
  await assertOrgMayAct(7)
  await assertOrgMayAct(null)
  findMany.mockResolvedValue([row("org", "7", "suspend")])
  const error = await assertOrgMayAct(7).catch((e: unknown) => e)
  expect(error).toBeInstanceOf(AccountRestrictedError)
  const res = restrictedResponse(error as AccountRestrictedError)
  expect(res.status).toBe(403)
  expect(await res.json()).toMatchObject({ code: "account_restricted", restriction: { scope: "org" } })
  members.mockResolvedValue([{ clerk_user_id: "m1" }])
  expect(await restrictedUserIds("customer")).toEqual(new Set(["m1"]))
})
