import { describe, expect, it } from "vitest"

import { MARKET_KEYS, marketCircle, marketsIn } from "./market-areas"
import { marketAt } from "./markets"

describe("market areas", () => {
  it("reads a campaign's market list, ignoring unknown names", () => {
    expect(marketsIn("Westlands, Kilimani, Kisumu")).toEqual(["Westlands", "Kilimani"])
    expect(marketsIn(null)).toEqual([])
  })

  it("draws closed circles centred on their own market", () => {
    for (const key of MARKET_KEYS) {
      const ring = marketCircle(key)
      expect(ring[0]).toEqual(ring.at(-1))
      const open = ring.slice(0, -1)
      const mean = (i: 0 | 1) => open.reduce((sum, p) => sum + p[i], 0) / open.length
      expect(marketAt([mean(0), mean(1)])).toBe(key)
    }
  })
})
