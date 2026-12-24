import { MARKET_KEYS, type MarketKey } from "../market-areas"
import type { LngLat } from "../types"

import SHAPES from "./market-shapes.json"

/**
 * The markets' H3 cells and outlines as plain coordinates, so the phone apps can draw and look up
 * the same areas as the web without loading h3-js (it breaks at import on Hermes). The JSON is
 * written from `../markets` by market-shapes.test.ts: run `npx vitest run -u` in packages/geo
 * after changing the anchors.
 */
export const MARKET_SHAPES = SHAPES as unknown as Record<
  MarketKey,
  { cells: LngLat[][]; outline: LngLat[][][] }
>

const BOXES = MARKET_KEYS.map((key) => {
  const rings = MARKET_SHAPES[key].outline.flat()
  const lngs = rings.flat().map((p) => p[0])
  const lats = rings.flat().map((p) => p[1])
  return { key, rings, west: Math.min(...lngs), east: Math.max(...lngs), south: Math.min(...lats), north: Math.max(...lats) }
})

/** Which market a point falls in, or null outside every market. */
export function marketAt([x, y]: LngLat): MarketKey | null {
  for (const box of BOXES) {
    if (x < box.west || x > box.east || y < box.south || y > box.north) continue
    // Even-odd rule over every ring, so holes and separate pieces come out right.
    let inside = false
    for (const ring of box.rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i]!
        const [xj, yj] = ring[j]!
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
      }
    }
    if (inside) return box.key
  }
  return null
}
