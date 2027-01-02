import { describe, expect, it } from "vitest"

import {
  changedAmounts,
  disburseBalanceCheck,
  disburseReceiptTitle,
  mergeAmounts,
  parseBalanceShortBody,
  payoutsToSend,
  canSendPayout,
  moneyOutcomeUnknown,
  refundOutcome,
  savedAmounts,
  settleDisburse,
  shiftMonth,
  type DisburseBatchItem,
} from "./payout-ui"

const batch: DisburseBatchItem[] = [
  { id: 1, name: "Mary", amountKes: 4500, feeKes: 30 },
  { id: 2, name: "Juma", amountKes: 3000, feeKes: 30 },
  { id: 3, name: "Amina", amountKes: 2000, feeKes: 30 },
]

describe("settleDisburse", () => {
  it("counts only what was actually sent: rows the API skipped moved no money", () => {
    const out = settleDisburse(batch, { skipped: [{ id: 2, reason: "No payout details" }] })
    expect(out.sent.map((r) => r.id)).toEqual([1, 3])
    expect(out.skipped).toEqual([{ name: "Juma", reason: "No payout details", amountKes: batch[1]!.amountKes }])
    expect(out.totalKes).toBe(6500)
    expect(out.feesKes).toBe(60)
  })

  it("treats a batch with nothing skipped as fully sent", () => {
    const out = settleDisburse(batch, { skipped: [] })
    expect(out.sent).toHaveLength(3)
    expect(out.totalKes).toBe(9500)
    expect(out.feesKes).toBe(90)
  })

  it("ignores a skipped id that was never in the batch", () => {
    const out = settleDisburse(batch, { skipped: [{ id: 99, reason: "Unknown" }] })
    expect(out.sent).toHaveLength(3)
    expect(out.skipped).toEqual([])
  })
})

describe("disburseReceiptTitle", () => {
  it("is never 'Payouts sent' unless every row went", () => {
    expect(disburseReceiptTitle(settleDisburse(batch, { skipped: [] }))).toBe("Payouts sent")
    expect(disburseReceiptTitle(settleDisburse(batch, { skipped: [{ id: 1, reason: "x" }] }))).toBe(
      "Some payouts weren’t sent",
    )
  })

  it("says 'Nothing was sent' when every row was refused", () => {
    const all = batch.map((b) => ({ id: b.id, reason: "Paystack refused" }))
    expect(disburseReceiptTitle(settleDisburse(batch, { skipped: all }))).toBe("Nothing was sent")
  })

  it("says 'Nothing was sent' for an empty batch rather than claiming success", () => {
    expect(disburseReceiptTitle(settleDisburse([], { skipped: [] }))).toBe("Nothing was sent")
  })
})

describe("disburseBalanceCheck", () => {
  it("is ok when the balance covers the total plus fees, exactly or with room to spare", () => {
    expect(disburseBalanceCheck(6590, 6500, 90)).toEqual({ state: "ok", requiredKes: 6590 })
    expect(disburseBalanceCheck(100000, 6500, 90)).toEqual({ state: "ok", requiredKes: 6590 })
  })

  it("is short by one shilling when the balance is one under", () => {
    expect(disburseBalanceCheck(6589, 6500, 90)).toEqual({ state: "short", requiredKes: 6590, shortByKes: 1 })
  })

  it("pauses sending when the balance can't be read, instead of guessing", () => {
    expect(disburseBalanceCheck(null, 6500, 90)).toEqual({ state: "unavailable", requiredKes: 6590 })
  })

  it("treats a zero balance as short, not unavailable", () => {
    expect(disburseBalanceCheck(0, 100, 5).state).toBe("short")
  })
})

describe("parseBalanceShortBody", () => {
  it("reads the numbers the API sends with a 402", () => {
    expect(parseBalanceShortBody({ error: "Not enough", balanceKes: 1000, requiredKes: 6590 })).toEqual({
      balanceKes: 1000,
      requiredKes: 6590,
    })
  })

  it("returns null for anything that isn't that shape", () => {
    expect(parseBalanceShortBody(undefined)).toBeNull()
    expect(parseBalanceShortBody(null)).toBeNull()
    expect(parseBalanceShortBody("402")).toBeNull()
    expect(parseBalanceShortBody({ error: "x" })).toBeNull()
    expect(parseBalanceShortBody({ balanceKes: "1000", requiredKes: 5 })).toBeNull()
    expect(parseBalanceShortBody({ balanceKes: Number.NaN, requiredKes: 5 })).toBeNull()
  })
})

describe("shiftMonth", () => {
  it("steps within a year", () => {
    expect(shiftMonth("2026-05", 1)).toBe("2026-06")
    expect(shiftMonth("2026-05", -1)).toBe("2026-04")
  })

  it("rolls over a year boundary in both directions", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01")
    expect(shiftMonth("2026-01", -1)).toBe("2025-12")
  })

  it("steps several months at once and zero is a no-op", () => {
    expect(shiftMonth("2026-11", -11)).toBe("2025-12")
    expect(shiftMonth("2026-11", 14)).toBe("2028-01")
    expect(shiftMonth("2026-11", 0)).toBe("2026-11")
  })
})

describe("moneyOutcomeUnknown", () => {
  it("only trusts a refusal: no answer, a timeout or a server error may have moved money", () => {
    for (const status of [400, 402, 403, 409, 422]) expect(moneyOutcomeUnknown(status)).toBe(false)
    for (const status of [null, 408, 500, 502, 504]) expect(moneyOutcomeUnknown(status)).toBe(true)
  })
})

describe("refundOutcome", () => {
  it("says sent only when every part went", () => {
    expect(refundOutcome({ refundIds: [1, 2] }).ok).toBe(true)
    expect(refundOutcome({ refundIds: [1, 2], rejected: 2, unconfirmed: 0 })).toMatchObject({ ok: false, title: expect.stringContaining("No money was sent") })
    expect(refundOutcome({ refundIds: [1, 2], rejected: 1, unconfirmed: 1 }).title).toMatch(/1 refused.*1 not confirmed/)
  })
})

it("only unsent, failed and reversed payouts can be sent", () => {
  expect(["pending", "processing", "settled", "failed", "reversed"].filter(canSendPayout)).toEqual(["pending", "failed", "reversed"])
})

describe("changedAmounts", () => {
  const row = (driverProfileId: number, amountKes: number | null, status = "pending") => ({ driverProfileId, payout: amountKes === null ? null : { amountKes, status } })

  it("sends only what differs from what was loaded, so a colleague's change to another row stands", () => {
    const rows = [row(1, 400), row(2, 400), row(3, null), row(4, null)]
    expect(changedAmounts({ 1: "400", 2: "500", 3: "250", 4: "" }, rows)).toEqual([
      { driverProfileId: 2, amountKes: 500 },
      { driverProfileId: 3, amountKes: 250 },
    ])
    expect(changedAmounts(savedAmounts(rows), rows)).toEqual([])
  })

  it("leaves out the same amount written another way, no amount, and a payout that can't be changed", () => {
    expect(changedAmounts({ 1: " 400.0 ", 2: "", 3: "0", 4: "500" }, [row(1, 400), row(2, 400), row(3, 400), row(4, 400, "processing")])).toEqual([])
  })
})

describe("mergeAmounts", () => {
  const row = (driverProfileId: number, amountKes: number | null, status = "pending") => ({ driverProfileId, payout: amountKes === null ? null : { amountKes, status } })
  const before = savedAmounts([row(1, 400), row(2, 400), row(3, null), row(4, 400), row(5, 400)])

  it("keeps what was typed and takes everything else as it is saved now", () => {
    const typed = { ...before, 1: "500", 3: "250", 4: "" }
    // A colleague changed 2, and saved 3 for the first time.
    expect(mergeAmounts(typed, before, [row(1, 400), row(2, 900), row(3, 700), row(4, 400), row(5, 400)])).toEqual({ 1: "500", 2: "900", 3: "250", 4: "", 5: "400" })
  })

  it("shows what was really sent once a payout can't be changed", () => {
    expect(mergeAmounts({ ...before, 1: "500" }, before, [row(1, 400, "processing")])).toEqual({ 1: "400" })
  })

  it("drops a driver who left the run and adds a new one", () => {
    expect(mergeAmounts({ ...before, 1: "500" }, before, [row(6, 100), row(7, null)])).toEqual({ 6: "100", 7: "" })
  })
})

describe("payoutsToSend", () => {
  const row = (driverProfileId: number, status: string | null, amountKes = 1000, hold: object | null = null) => ({ driverProfileId, hold, payout: status ? { amountKes, status } : null })

  it("takes only saved drivers who were filled in, aren't on hold and haven't been sent", () => {
    const saved = [row(1, "pending"), row(2, null), row(3, "pending", 1000, { id: 9 }), row(4, "processing"), row(5, "pending")]
    const { ready, different } = payoutsToSend(saved, { 1: 1000, 2: 1000, 3: 1000, 4: 1000 })
    expect(ready.map((r) => r.driverProfileId)).toEqual([1])
    expect(different).toEqual([])
  })

  it("names a driver whose saved amount isn't the one that was on screen", () => {
    expect(payoutsToSend([row(1, "pending", 9000), row(2, "pending")], { 1: 1000, 2: 1000 }).different.map((r) => r.driverProfileId)).toEqual([1])
  })
})
