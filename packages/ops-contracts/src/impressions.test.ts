import { describe, expect, it } from "vitest"

import { DAYPARTS } from "./analytics"
import { CAMPAIGN_MARKETS } from "./enums"
import { estimateViews, peopleInView, viewsPerPlay } from "./impressions"

describe("peopleInView", () => {
  const base = { walkersPerHour: 0, ridersPerHour: 0, trafficKmh: 18, taxiKmh: 18, viewMetres: 30, seconds: 15 }

  it("adds walkers already in view to those the taxi reaches while the ad runs", () => {
    // 4,500 an hour at 4.5 km/h is 1 walker a metre: 30 in view, plus 75 m driven in 15 s at 18 km/h.
    expect(peopleInView({ ...base, walkersPerHour: 4500 })).toBeCloseTo(105)
  })

  it("still counts walkers going past a parked screen", () => {
    // Parked, they arrive at their own walking pace: 4.5 km/h for 15 s is 18.75 m.
    expect(peopleInView({ ...base, walkersPerHour: 4500, taxiKmh: 0 })).toBeCloseTo(48.75)
  })

  it("counts people in traffic as those in view plus those who pass", () => {
    // 3,600 an hour is 1 a second: 6 s to cross 30 m at 18 km/h, plus 15 s of ad.
    expect(peopleInView({ ...base, ridersPerHour: 3600 })).toBeCloseTo(21)
  })
})

describe("viewsPerPlay", () => {
  it("gives an ordered, finite range everywhere there are counts", () => {
    for (const market of CAMPAIGN_MARKETS.filter((m) => m !== "Karen")) {
      for (const daypart of DAYPARTS) {
        const v = viewsPerPlay(market, daypart, 15)!
        expect(v.low, `${market} ${daypart}`).toBeGreaterThan(0)
        expect(v.likely).toBeGreaterThan(v.low)
        expect(v.high).toBeGreaterThan(v.likely)
        expect(Number.isFinite(v.high)).toBe(true)
      }
    }
  })

  it("has no answer for Karen, an unknown area or an ad with no length", () => {
    expect(viewsPerPlay("Karen", "morning", 15)).toBeNull()
    expect(viewsPerPlay("Kisumu", "morning", 15)).toBeNull()
    expect(viewsPerPlay("toString", "morning", 15)).toBeNull()
    expect(viewsPerPlay("CBD", "morning", 0)).toBeNull()
  })

  it("gives a longer ad more views, but not in proportion", () => {
    const short = viewsPerPlay("CBD", "midday", 15)!.likely
    const long = viewsPerPlay("CBD", "midday", 60)!.likely
    expect(long).toBeGreaterThan(short)
    expect(long).toBeLessThan(short * 4)
  })

  it("is quieter at night than by day", () => {
    expect(viewsPerPlay("CBD", "night", 15)!.likely).toBeLessThan(viewsPerPlay("CBD", "midday", 15)!.likely)
  })
})

describe("the size of the answer", () => {
  it("keeps a whole screen's day in a believable range", () => {
    // 15 daytime hours of back-to-back 15-second ads. Car-top sellers quote 40,000 to 70,000 a day for
    // the whole screen, unsourced. Far outside that means an input is wrong, not that the area is busy.
    const areas = CAMPAIGN_MARKETS.filter((m) => m !== "Karen")
    const daily = areas.map((m) =>
      (["morning", "midday", "evening"] as const).reduce((sum, d) => sum + viewsPerPlay(m, d, 15)!.likely * 5 * 240, 0),
    )
    expect(Math.min(...daily)).toBeGreaterThan(20_000)
    expect(Math.max(...daily)).toBeLessThan(120_000)
  })
})

describe("estimateViews", () => {
  it("adds up plays across areas and times", () => {
    const one = viewsPerPlay("CBD", "morning", 15)!
    const two = viewsPerPlay("Westlands", "evening", 15)!
    const r = estimateViews(
      [
        { market: "CBD", daypart: "morning", plays: 100 },
        { market: "Westlands", daypart: "evening", plays: 50 },
      ],
      15,
    )
    expect(r.views!.likely).toBe(Math.round(one.likely * 100 + two.likely * 50))
    expect(r.withoutData).toEqual([])
  })

  it("names the areas it left out, once each", () => {
    const r = estimateViews(
      [
        { market: "CBD", daypart: "morning", plays: 10 },
        { market: "Karen", daypart: "morning", plays: 10 },
        { market: "Karen", daypart: "evening", plays: 10 },
      ],
      15,
    )
    expect(r.views!.likely).toBeGreaterThan(0)
    expect(r.withoutData).toEqual(["Karen"])
  })

  it("is null, never 0, when nothing can be estimated", () => {
    expect(estimateViews([{ market: "Karen", daypart: "morning", plays: 10 }], 15).views).toBeNull()
    expect(estimateViews([], 15).views).toBeNull()
  })
})
