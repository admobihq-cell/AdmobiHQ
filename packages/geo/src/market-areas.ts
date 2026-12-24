import type { LngLat } from "./types"

/** The campaign markets. Keys must stay identical to the wizard's MARKETS and pricing's zones. */
export const MARKET_KEYS = ["CBD", "Westlands", "Karen", "Kilimani", "Mombasa Rd", "Eastlands"] as const
export type MarketKey = (typeof MARKET_KEYS)[number]

export const MARKET_ANCHORS: Record<MarketKey, { center: LngLat; rings: number }> = {
  CBD: { center: [36.8219, -1.2864], rings: 2 },
  Westlands: { center: [36.805, -1.265], rings: 2 },
  Kilimani: { center: [36.785, -1.29], rings: 2 },
  // Karen's eastern edge along Lang'ata Rd, where the network's routes run.
  Karen: { center: [36.755, -1.33], rings: 3 },
  "Mombasa Rd": { center: [36.845, -1.318], rings: 3 },
  Eastlands: { center: [36.865, -1.29], rings: 3 },
}

/** The markets named in a campaign's comma-separated `market`; anything unknown is left out. */
export function marketsIn(market: string | null | undefined): MarketKey[] {
  const names = new Set((market ?? "").split(",").map((name) => name.trim()))
  return MARKET_KEYS.filter((key) => names.has(key))
}

/**
 * A market as a circle (closed GeoJSON ring), for phone maps that can't carry h3-js. One ring of
 * cells is about 0.8 km; drawn slightly small so neighbouring markets stay readable.
 */
export function marketCircle(key: MarketKey, points = 48): LngLat[] {
  const { center, rings } = MARKET_ANCHORS[key]
  const degrees = (rings * 0.55) / 111.32
  const ring = Array.from({ length: points }, (_, i): LngLat => {
    const angle = (i / points) * 2 * Math.PI
    // Nairobi sits on the equator, so a degree of longitude and of latitude are the same length.
    return [center[0] + degrees * Math.cos(angle), center[1] + degrees * Math.sin(angle)]
  })
  return [...ring, ring[0]!]
}
