import { describe, expect, it } from "vitest"

import {
  bandTiles,
  clientLine,
  flightWeeksLabel,
  formatCheckedOn,
  storyTiles,
  validateFlightEnd,
  validateImpressions,
} from "./display"

const range = { low: 900_000, likely: 1_200_000, high: 1_500_000 }

describe("validateImpressions", () => {
  it("accepts all three blank or all three in order", () => {
    expect(validateImpressions(null)).toBe(true)
    expect(validateImpressions({})).toBe(true)
    expect(validateImpressions({ low: 900, likely: 1200, high: 1500 })).toBe(true)
  })

  it("rejects a partly filled range", () => {
    expect(validateImpressions({ likely: 1200 })).toBe(
      "Fill in low, likely and high, or leave all three blank.",
    )
  })

  it("rejects a range out of order", () => {
    expect(validateImpressions({ low: 1300, likely: 1200, high: 1500 })).toBe("Low must be ≤ likely ≤ high.")
  })
})

describe("validateFlightEnd", () => {
  it("rejects an end before the start and allows the same day", () => {
    expect(validateFlightEnd("2026-11-01", "2026-11-04")).toBe("Flight end can't be before flight start.")
    expect(validateFlightEnd("2026-11-04", "2026-11-04")).toBe(true)
  })

  it("still requires the end date: a custom validate replaces Payload's required check", () => {
    expect(validateFlightEnd(null, "2026-11-04")).toBe("Add the flight end date.")
    expect(validateFlightEnd(undefined, undefined)).toBe("Add the flight end date.")
  })
})

describe("bandTiles", () => {
  it("shows plays, estimated impressions with range, and zones", () => {
    expect(
      bandTiles({ playsCounted: 48210, impressions: range, zones: [{ zone: "CBD", plays: 1 }], markets: "Nairobi" }),
    ).toEqual([
      { value: "48,210", label: "plays", badge: "counted" },
      { value: "1,200,000", label: "impressions", badge: "estimated", range: "900,000 to 1,500,000" },
      { value: "1", label: "zone covered" },
    ])
  })

  it("falls back to hours on screen when there is no estimate", () => {
    expect(bandTiles({ playsCounted: 10, screenHours: 402, markets: "Nairobi" })[1]).toEqual({
      value: "402",
      label: "hours on screen",
      badge: "counted",
    })
  })

  it("never shows 0 zones: plays and markets only when nothing else is set", () => {
    expect(bandTiles({ playsCounted: 10, zones: [], markets: "Nairobi, Mombasa" })).toEqual([
      { value: "10", label: "plays", badge: "counted" },
      { value: "Nairobi, Mombasa", label: "markets" },
    ])
  })
})

describe("storyTiles", () => {
  it("shows plays, impressions, hours and zones when all are set", () => {
    const tiles = storyTiles({
      playsCounted: 1,
      impressions: range,
      screenHours: 2,
      zones: [
        { zone: "CBD", plays: 1 },
        { zone: "Westlands", plays: 1 },
      ],
      markets: "Nairobi",
    })
    expect(tiles.map((t) => t.label)).toEqual(["plays", "impressions", "hours on screen", "zones covered"])
  })

  it("shows plays and markets when only plays are set", () => {
    expect(storyTiles({ playsCounted: 1, markets: "Nairobi" }).map((t) => t.label)).toEqual(["plays", "markets"])
  })
})

describe("clientLine", () => {
  it("joins brand and descriptor, or shows the descriptor alone for anonymous stories", () => {
    expect(clientLine("Fairdeal", "Furniture retail")).toBe("Fairdeal · Furniture retail")
    expect(clientLine(null, "A Nairobi bank")).toBe("A Nairobi bank")
    expect(clientLine("  ", "A Nairobi bank")).toBe("A Nairobi bank")
  })
})

describe("formatCheckedOn", () => {
  it("formats as d MMM yyyy", () => {
    expect(formatCheckedOn("2026-12-12T00:00:00.000Z")).toBe("12 Dec 2026")
  })
})

describe("flightWeeksLabel", () => {
  it("counts days inclusively and rounds to weeks from 7 days", () => {
    expect(flightWeeksLabel("2026-11-04", "2026-11-24")).toBe("3 weeks")
    expect(flightWeeksLabel("2026-11-04", "2026-11-10")).toBe("1 week")
    expect(flightWeeksLabel("2026-11-04", "2026-11-08")).toBe("5 days")
  })
})
