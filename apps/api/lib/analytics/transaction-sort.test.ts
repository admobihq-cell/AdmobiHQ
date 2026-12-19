import { describe, expect, it } from "vitest"

import { TRANSACTION_SORTS, resolveTransactionSortSql } from "@/lib/analytics/finance-queries"

// The returned string is interpolated as raw SQL (Prisma.raw), so it must only
// ever be one of the fixed whitelist fragments — never attacker-controlled text.
describe("resolveTransactionSortSql", () => {
  it("returns the matching fragment for every known sort", () => {
    for (const sort of TRANSACTION_SORTS) {
      expect(resolveTransactionSortSql(sort)).toMatch(/^(occurred_at|amount_kes) (ASC|DESC), id (ASC|DESC)$/)
    }
  })

  it("defaults to date_desc when the sort is missing", () => {
    expect(resolveTransactionSortSql(undefined)).toBe("occurred_at DESC, id DESC")
  })

  it("rejects unknown and prototype keys (no injection, no prototype-chain hit)", () => {
    for (const bad of ["", "evil", "amount_kes; DROP TABLE payouts", "__proto__", "toString", "constructor"]) {
      expect(resolveTransactionSortSql(bad)).toBe("occurred_at DESC, id DESC")
    }
  })
})
