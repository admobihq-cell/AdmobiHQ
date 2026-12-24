import type { FeatureCollection, LineString, Point, Polygon } from "geojson"
import {
  BASEMAP_PRESETS,
  DEFAULT_BASEMAP,
  MARKET_ANCHORS,
  MARKET_KEYS,
  NAIROBI_CORRIDORS,
  PLAY_POINTS,
  marketCircle,
  type LngLat,
  type MarketKey,
} from "@workspace/geo"

export type MapLayers = { coverage: boolean; routes: boolean; plays: boolean }
export type CoverageMapProps = { running: MarketKey[]; layers: MapLayers; dark: boolean }

export const mapStyleUrl = (dark: boolean) => BASEMAP_PRESETS[DEFAULT_BASEMAP][dark ? "dark" : "light"]
export const MAP_FONT = BASEMAP_PRESETS[DEFAULT_BASEMAP].textFont

export function mapColors(dark: boolean) {
  return dark
    ? { area: "#E08A63", areaText: "#F6C9B2", route: "#F4F1EA", other: "#A39C8F", halo: "#1B1A17" }
    : { area: "#B14E22", areaText: "#7A3214", route: "#1B1A17", other: "#6E685C", halo: "#FFFFFF" }
}

type Area = { name: string; on: boolean }

export function areaShapes(running: MarketKey[]): FeatureCollection<Polygon, Area> {
  return {
    type: "FeatureCollection",
    features: MARKET_KEYS.map((name) => ({
      type: "Feature",
      properties: { name, on: running.includes(name) },
      geometry: { type: "Polygon", coordinates: [marketCircle(name)] },
    })),
  }
}

export function areaLabels(running: MarketKey[]): FeatureCollection<Point, Area> {
  return {
    type: "FeatureCollection",
    features: MARKET_KEYS.map((name) => ({
      type: "Feature",
      properties: { name, on: running.includes(name) },
      geometry: { type: "Point", coordinates: MARKET_ANCHORS[name].center },
    })),
  }
}

/** Example data until real routes and plays reach advertisers; the screen says so. */
export const SAMPLE_ROUTES: FeatureCollection<LineString> = {
  type: "FeatureCollection",
  features: NAIROBI_CORRIDORS.map((c) => ({
    type: "Feature",
    properties: { name: c.name },
    geometry: { type: "LineString", coordinates: c.coordinates },
  })),
}
export const SAMPLE_PLAYS = PLAY_POINTS

/** South-west and north-east corners around the running areas, or every area when none is. */
export function mapBounds(running: MarketKey[]): { sw: LngLat; ne: LngLat } {
  const points = (running.length ? running : MARKET_KEYS).flatMap((key) => marketCircle(key, 8))
  const lng = points.map((p) => p[0])
  const lat = points.map((p) => p[1])
  return { sw: [Math.min(...lng), Math.min(...lat)], ne: [Math.max(...lng), Math.max(...lat)] }
}
