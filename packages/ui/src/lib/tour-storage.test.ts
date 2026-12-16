// Run: npx tsx --test packages/ui/src/lib/tour-storage.test.ts
import assert from "node:assert/strict"
import { test } from "node:test"

import { accountTourCompleted, markTourCompleted, withTourCompleted, type TourAccount } from "./tour-storage"

test("completion merges into unsafeMetadata without dropping other keys", () => {
  const before = { companyName: "Acme Media", tours: { ops: { completedAt: "2026-01-01" } } }
  const after = withTourCompleted(before, "customer", "2026-12-16")
  assert.deepEqual(after, {
    companyName: "Acme Media",
    tours: { ops: { completedAt: "2026-01-01" }, customer: { completedAt: "2026-12-16" } },
  })
  assert.equal(accountTourCompleted(after, "customer"), true)
  assert.equal(accountTourCompleted(after, "driver"), false)
  assert.equal(accountTourCompleted(undefined, "customer"), false)
  assert.equal(accountTourCompleted({ tours: "junk" }, "customer"), false)
})

test("markTourCompleted writes the account once and survives a failed write", async () => {
  const writes: unknown[] = []
  const account: TourAccount = {
    id: "user_1",
    unsafeMetadata: { companyName: "Acme Media" },
    update: async (params) => {
      writes.push(params.unsafeMetadata)
    },
  }
  await markTourCompleted(account, "customer")
  assert.equal(writes.length, 1)
  assert.equal((writes[0] as { companyName: string }).companyName, "Acme Media")

  const done: TourAccount = { ...account, unsafeMetadata: writes[0] as Record<string, unknown> }
  await markTourCompleted(done, "customer")
  assert.equal(writes.length, 1, "already on the account: no second write")

  const failing: TourAccount = { ...account, update: async () => Promise.reject(new Error("offline")) }
  await markTourCompleted(failing, "customer") // must not throw
})
