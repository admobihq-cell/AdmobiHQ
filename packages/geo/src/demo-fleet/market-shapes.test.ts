import { cellToLatLng } from "h3-js"
import { expect, test } from "vitest"

import { MARKET_CELLS, MARKET_KEYS, cellRing, marketAt as h3MarketAt, marketOutline } from "../markets"
import { VEHICLES, poseAt } from "./fleet"
import { marketAt } from "./market-shapes"

/** Six decimals is about 10 cm. */
const round = (_: string, v: unknown) => (typeof v === "number" ? Math.round(v * 1e6) / 1e6 : v)

test("market-shapes.json matches the H3 cells", async () => {
  const shapes = Object.fromEntries(
    MARKET_KEYS.map((m) => [m, { cells: MARKET_CELLS[m].map(cellRing), outline: marketOutline(m) }]),
  )
  await expect(`${JSON.stringify(shapes, round)}\n`).toMatchFileSnapshot("./market-shapes.json")
})

test("looks up the same market as H3, at every cell and along every road", () => {
  for (const m of MARKET_KEYS) {
    for (const cell of MARKET_CELLS[m]) {
      const [lat, lng] = cellToLatLng(cell)
      expect(marketAt([lng, lat])).toBe(m)
    }
  }
  let differ = 0
  let points = 0
  for (const v of VEHICLES) {
    for (let t = 0; t < 6000; t += 3) {
      const p = poseAt(v, t).position
      points += 1
      if (marketAt(p) !== h3MarketAt(p)) differ += 1
    }
  }
  // Only a point within centimetres of an edge may land on the other side.
  expect(differ / points).toBeLessThan(0.0005)
})
