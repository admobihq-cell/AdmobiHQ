import { cellToBoundary, cellToLatLng, cellsToMultiPolygon, greatCircleDistance, gridDisk, latLngToCell } from "h3-js"

import { MARKET_ANCHORS as ANCHORS, MARKET_KEYS, type MarketKey } from "./market-areas"
import type { LngLat } from "./types"

/**
 * The campaign markets as sets of H3 cells. Kept off the package root export
 * (subpath `@workspace/geo/markets` only) so the mobile apps never bundle
 * h3-js.
 *
 * Keys must stay identical to the wizard's MARKETS (customer-web
 * campaign-wizard.tsx) and `marketZoneIds` in ops-contracts pricing.ts.
 * Resolution 8 (~0.74 km² cells) matches the planned audience index, so
 * targeting, plays and foot traffic can all be reported per cell.
 *
 * Coverage is a hex disk around each anchor; where two disks overlap the
 * cell goes to the nearer anchor. Approximate neighbourhoods, not surveyed
 * boundaries — fine for maps and demos, refine per-cell when it matters.
 */
export const MARKET_H3_RES = 8

export { MARKET_KEYS, type MarketKey }

const anchorCell = (m: MarketKey) =>
  latLngToCell(ANCHORS[m].center[1], ANCHORS[m].center[0], MARKET_H3_RES)

function distanceKm(cell: string, m: MarketKey): number {
  const [lat, lng] = cellToLatLng(cell)
  const [aLng, aLat] = ANCHORS[m].center
  return greatCircleDistance([lat, lng], [aLat, aLng], "km")
}

/** cell index → market. Disjoint: an overlapped cell goes to the nearer anchor. */
const CELL_MARKET = new Map<string, MarketKey>()
for (const m of MARKET_KEYS) {
  for (const cell of gridDisk(anchorCell(m), ANCHORS[m].rings)) {
    const owner = CELL_MARKET.get(cell)
    if (!owner || distanceKm(cell, m) < distanceKm(cell, owner)) CELL_MARKET.set(cell, m)
  }
}

export const MARKET_CELLS = Object.fromEntries(
  MARKET_KEYS.map((m) => [m, [...CELL_MARKET].filter(([, owner]) => owner === m).map(([cell]) => cell)]),
) as Record<MarketKey, string[]>

/** Which market a point falls in, or null outside every market. */
export function marketAt([lng, lat]: LngLat): MarketKey | null {
  return CELL_MARKET.get(latLngToCell(lat, lng, MARKET_H3_RES)) ?? null
}

export function marketCenter(m: MarketKey): LngLat {
  return ANCHORS[m].center
}

/** GeoJSON ring ([lng, lat], closed) of one cell. */
export function cellRing(cell: string): LngLat[] {
  return cellToBoundary(cell, true) as LngLat[]
}

/** A market's dissolved outline as GeoJSON MultiPolygon coordinates. */
export function marketOutline(m: MarketKey): LngLat[][][] {
  return cellsToMultiPolygon(MARKET_CELLS[m], true) as LngLat[][][]
}
