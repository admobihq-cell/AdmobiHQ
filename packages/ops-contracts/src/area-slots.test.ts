import { describe, expect, it } from "vitest"

import {
  allocatePlays,
  bookableMarkets,
  campaignDayparts,
  capacityUnits,
  changedScreenHours,
  daysInRange,
  playsBudgetKes,
  previewBooking,
  pricePerPlayKes,
  slotUnits,
  spaceState,
  type AreaCapacityDto,
  type SlotCell,
} from "./area-slots"

const cell = (market: string, freeUnits: number | null, day = "2027-01-04"): SlotCell => ({
  market,
  day,
  daypart: "morning",
  freeUnits,
})

function booked(result: ReturnType<typeof allocatePlays>) {
  if (!result.ok) throw new Error(result.reason)
  return result
}

describe("space", () => {
  it("counts 30 loops an hour, 7 slots for sale", () => {
    expect(capacityUnits(10)).toBe(2_100)
    expect(capacityUnits(0)).toBe(0)
  })

  it("charges longer ads more slots", () => {
    expect([10, 15, 30, 60].map(slotUnits)).toEqual([1, 1, 2, 4])
  })

  it("lists areas, periods and days", () => {
    expect(bookableMarkets("Westlands, Atlantis, CBD")).toEqual(["CBD", "Westlands"])
    expect(campaignDayparts(null)).toHaveLength(4)
    expect(campaignDayparts("night, morning")).toEqual(["morning", "night"])
    expect(daysInRange("2026-12-31", "2027-01-02")).toEqual(["2026-12-31", "2027-01-01", "2027-01-02"])
  })
})

describe("allocatePlays", () => {
  it("charges each area its own rate", () => {
    expect(pricePerPlayKes("Eastlands", 15)).toBeCloseTo(10.4)
    expect(pricePerPlayKes("CBD", 15)).toBeCloseTo(20.8)
    const r = booked(allocatePlays({ cells: [cell("Eastlands", 1000), cell("CBD", 1000)], budgetKes: 3120, slotSeconds: 15 }))
    expect(r.bookings.map((b) => b.plays)).toEqual([100, 100])
    expect(r.costKes).toBe(3120)
  })

  it("matches the example quoted to the client: KES 100,000 in Westlands", () => {
    const cells = daysInRange("2027-01-01", "2027-01-14").map((d) => cell("Westlands", 2_100, d))
    const r = booked(allocatePlays({ cells, budgetKes: 100_000, slotSeconds: 15 }))
    expect(r.plays).toBe(6_410)
    expect(r.costKes).toBeLessThanOrEqual(100_000)
  })

  it("gives a full cell nothing and never goes over what's free", () => {
    const cells = [cell("Eastlands", 0), cell("Eastlands", 7, "2027-01-05"), cell("Eastlands", 500, "2027-01-06")]
    const r = booked(allocatePlays({ cells, budgetKes: 3_000, slotSeconds: 30 }))
    expect(r.bookings.some((b) => b.day === "2027-01-04")).toBe(false)
    for (const b of r.bookings) {
      expect(b.units).toBe(b.plays * 2)
      expect(b.units).toBeLessThanOrEqual(b.freeUnits!)
    }
  })

  it("refuses a budget bigger than the space, and the budget it offers fits", () => {
    const cells = [cell("Westlands", 33), cell("Eastlands", 21)]
    const r = allocatePlays({ cells, budgetKes: 50_000, slotSeconds: 60 })
    expect(r).toMatchObject({ ok: false, reason: "no_space" })
    if (r.ok) return
    expect(allocatePlays({ cells, budgetKes: r.maxBudgetKes, slotSeconds: 60 }).ok).toBe(true)
  })

  it("doesn't limit an area whose hours ops hasn't entered, but still respects the others", () => {
    const r = booked(allocatePlays({ cells: [cell("Eastlands", 5), cell("Karen", null)], budgetKes: 100_000, slotSeconds: 15 }))
    expect(r.bookings.find((b) => b.market === "Eastlands")!.plays).toBe(5)
    expect(r.costKes).toBeGreaterThan(99_970)
    expect(r.costKes).toBeLessThanOrEqual(100_000)
  })

  it("refuses a budget that doesn't buy one play", () => {
    expect(allocatePlays({ cells: [cell("CBD", 100)], budgetKes: 5, slotSeconds: 15 })).toMatchObject({ reason: "too_small" })
  })

  it("holds for awkward numbers", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const cells = Array.from({ length: 1 + (seed % 9) }, (_, i) =>
        cell(["CBD", "Westlands", "Eastlands"][i % 3]!, (seed * 37 * (i + 1)) % 400, `2027-01-${10 + i}`),
      )
      const slotSeconds = [10, 15, 30, 60][seed % 4]!
      const budgetKes = (seed * 7919) % 60_000
      const r = allocatePlays({ cells, budgetKes, slotSeconds })
      if (!r.ok) continue
      expect(r.costKes).toBeLessThanOrEqual(budgetKes)
      for (const b of r.bookings) expect(b.units).toBeLessThanOrEqual(b.freeUnits!)
    }
  })
})

describe("playsBudgetKes", () => {
  const c = { market: "Eastlands", budgetKes: 100_000, bikes: 2, bikeSides: 1, days: 10 }
  it("pays for bikes first on a both campaign", () => {
    expect(playsBudgetKes({ ...c, format: "both" })).toBe(100_000 - 1_400 * 2 * 10)
    expect(playsBudgetKes({ ...c, format: "both", bikes: null })).toBe(100_000)
    expect(playsBudgetKes({ ...c, format: "taxi_top" })).toBe(100_000)
    expect(playsBudgetKes({ ...c, format: "delivery_bike" })).toBe(0)
  })
})

describe("previewBooking", () => {
  const c = {
    format: "taxi_top", market: "CBD, Eastlands", dayparts: "morning", slotSeconds: 15, budgetKes: 50_000,
    bikes: null, bikeSides: null, from: "2027-01-04", to: "2027-01-05", cells: undefined,
  }
  const every = (freeUnits: number) =>
    ["2027-01-04", "2027-01-05"].flatMap((day) => ["CBD", "Eastlands"].map((m) => cell(m, freeUnits, day)))

  it("says what the budget buys, at each area's own rate", () => {
    const p = previewBooking(c)!
    expect(p.plays).toBe(p.areas.reduce((sum, a) => sum + a.plays, 0))
    expect(p.areas.map((a) => a.market)).toEqual(["CBD", "Eastlands"])
    expect(p.areas[0]!.pricePerPlay).not.toBe(p.areas[1]!.pricePerPlay)
  })

  it("offers a budget that fits, counting the bikes, when there isn't enough space", () => {
    const both = { ...c, format: "both", bikes: 2, bikeSides: 1, budgetKes: 500_000, cells: every(100) }
    const p = previewBooking(both)!
    expect(p.refusal?.reason).toBe("no_space")
    expect(p.bikesKes).toBeGreaterThan(0)
    expect(previewBooking({ ...both, budgetKes: p.refusal!.maxBudgetKes })!.refusal).toBeNull()
  })

  it("has nothing to say without areas, dates or a budget", () => {
    expect(previewBooking({ ...c, market: null })).toBeNull()
    expect(previewBooking({ ...c, to: "" })).toBeNull()
    expect(previewBooking({ ...c, budgetKes: 0 })).toBeNull()
  })

  it("refuses a budget that doesn't cover the bikes, and a flight over a year", () => {
    const bikes = { ...c, format: "delivery_bike", bikes: 2, bikeSides: 1, budgetKes: 100 }
    const short = previewBooking(bikes)!
    expect(short.refusal?.reason).toBe("too_small")
    expect(previewBooking({ ...bikes, budgetKes: Math.ceil(short.bikesKes) })!.refusal).toBeNull()
    expect(previewBooking({ ...c, to: "2028-03-01" })!.refusal?.reason).toBe("too_long")
  })

  it("calls a period full only when no day can take the ad", () => {
    const cells = [cell("CBD", 1, "2027-01-04"), cell("CBD", 9, "2027-01-05"), cell("Karen", 1)]
    expect(spaceState(cells, "CBD", "morning", 15)).toBe("open")
    expect(spaceState(cells, "CBD", "morning", 30)).toBe("some_days_full")
    expect(spaceState(cells, "Karen", "morning", 30)).toBe("full")
    expect(spaceState(cells, "CBD", "night", 15)).toBe("unknown")
  })
})

describe("changedScreenHours", () => {
  const cells: AreaCapacityDto[] = [
    { market: "CBD", daypart: "morning", screen_hours: 10 },
    { market: "Karen", daypart: "morning", screen_hours: null },
  ]
  const edit = (morning: string) => changedScreenHours(cells, { "CBD|morning": morning })

  it("sends only what changed, with empty meaning no limit and 0 nothing for sale", () => {
    expect(changedScreenHours(cells, {}).changed).toEqual([])
    expect(edit("10").changed).toEqual([])
    expect(edit("2.5").changed).toEqual([{ ...cells[0], screen_hours: 2.5 }])
    expect(edit(" ").changed).toEqual([{ ...cells[0], screen_hours: null }])
    expect(edit("0").changed).toEqual([{ ...cells[0], screen_hours: 0 }])
  })

  it("names the cell that isn't a number from 0 to 4,000", () => {
    for (const bad of ["2,5", "-1", "4001", "ten"]) expect(edit(bad)).toEqual({ changed: [], invalid: cells[0] })
  })
})
