import {
  ADS,
  MARKET_SHAPES,
  VEHICLES,
  playAt,
  poseAt,
  routeCoords,
  targetZones,
  type AdId,
  type LngLat,
} from "@workspace/geo/demo-fleet"
import { BASEMAP_PRESETS, MARKET_ANCHORS, MARKET_KEYS, type BasemapId, type MarketKey } from "@workspace/geo"
import { useEffect, useMemo, useRef } from "react"

import { useNow } from "@/components/maps/use-now"

export type OpsMapProps = {
  basemap: BasemapId
  dark: boolean
  selectedId: string | null
  campaignId: AdId | null
  /** Keeps the selected vehicle in the middle. */
  following: boolean
  /** Where the person is, once they've asked. */
  me: LngLat | null
  /** A vehicle was tapped, or null for bare map. */
  onSelect: (id: string | null) => void
  onDrag: () => void
}

/** What a map has to draw; each key is the id of the source it goes in. */
export type FleetShapes = Record<"zones" | "names" | "route" | "vehicles" | "me", GeoJSON.FeatureCollection>

export type CameraMove =
  | { kind: "fly"; center: LngLat; zoom: number }
  | { kind: "follow"; center: LngLat }
  | { kind: "fit"; sw: LngLat; ne: LngLat }

const TERRA = "#9B4525"
const GREY = "#8A857D"
/** A working screen with nothing playing. */
const SCREEN_OFF = "#2B2F36"
export const FLY_MS = 900
export const FOLLOW_MS = 200

/** Each picture is half the size of the website's; `VEHICLE_SIZE` below allows for that. */
export const VEHICLE_IMAGES = {
  "taxi-white": require("@/assets/demo-fleet/taxi-white.png"),
  "taxi-silver": require("@/assets/demo-fleet/taxi-silver.png"),
  "taxi-graphite": require("@/assets/demo-fleet/taxi-graphite.png"),
  bike: require("@/assets/demo-fleet/bike.png"),
}

/** The lit screen on each vehicle's roof or box, at the same scale. Plain white shapes that take the ad's colour. */
export const SCREEN_IMAGES = {
  "taxi-screen": require("@/assets/demo-fleet/taxi-screen.png"),
  "bike-screen": require("@/assets/demo-fleet/bike-screen.png"),
}

const feature = (geometry: GeoJSON.Geometry, properties: GeoJSON.GeoJsonProperties): GeoJSON.Feature => ({
  type: "Feature",
  properties,
  geometry,
})
const collection = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features })

const bookedMarkets = (campaignId: AdId | null) =>
  campaignId ? MARKET_KEYS.filter((m) => targetZones(campaignId).includes(m)) : []

/** Markets a screen has just driven into; each pulses once. */
function pulsingAt(t: number): MarketKey[] {
  const zones = VEHICLES.filter((v) => v.status === "active").flatMap((v) => {
    const zone = playAt(v, t).zone.id
    return zone === "network" || zone === playAt(v, t - 1.4).zone.id ? [] : [zone]
  })
  return MARKET_KEYS.filter((m) => zones.includes(m))
}

function zoneShapes(campaignId: AdId | null, pulsing: string, dark: boolean) {
  const booked = bookedMarkets(campaignId)
  const color = campaignId ? ADS[campaignId].color : TERRA
  const zones = MARKET_KEYS.flatMap((m) => {
    const on = booked.includes(m)
    const look = { color: on ? color : TERRA }
    return [
      ...MARKET_SHAPES[m].cells.map((ring) =>
        feature({ type: "Polygon", coordinates: [ring] }, { ...look, fill: on ? 0.16 : 0.04, width: 0.6, line: 0.22 }),
      ),
      feature(
        { type: "MultiPolygon", coordinates: MARKET_SHAPES[m].outline },
        { ...look, fill: pulsing.split("|").includes(m) ? 0.16 : 0, width: on ? 2 : 1.4, line: 0.55 },
      ),
    ]
  })
  const names = MARKET_KEYS.map((m) =>
    feature(
      { type: "Point", coordinates: MARKET_ANCHORS[m].center },
      { name: m, color: booked.includes(m) ? color : dark ? "#A7AEC0" : "#5F5A53" },
    ),
  )
  return { zones: collection(zones), names: collection(names) }
}

function vehicleShapes(t: number, selectedId: string | null, campaignId: AdId | null) {
  return collection(
    VEHICLES.map((v) => {
      const { position, heading } = poseAt(v, t)
      const play = v.status === "active" ? playAt(v, t) : null
      const showing = campaignId !== null && play?.ad.id === campaignId
      const selected = v.id === selectedId
      const offline = v.status === "offline"
      const label = offline ? `${v.plate}, lost ${v.minutesAgo}m ago` : v.plate
      return feature(
        { type: "Point", coordinates: position },
        {
          id: v.id,
          kind: v.kind,
          icon: v.kind === "bike" ? "bike" : `taxi-${v.paint}`,
          heading,
          color: play ? play.ad.color : SCREEN_OFF,
          // A screen that has dropped off has no light to show.
          lit: offline ? 0 : 1,
          opacity: campaignId && !showing && !selected ? 0.3 : 1,
          sprite: offline ? 0.5 : 1,
          glow: play ? 0.75 : 0,
          ring: selected ? TERRA : showing ? play!.ad.color : GREY,
          ringOpacity: selected || showing || offline ? 1 : 0,
          label,
          // Named even when zoomed out.
          pinned: showing || offline || selected ? label : "",
        },
      )
    }),
  )
}

function campaignBounds(campaignId: AdId): { sw: LngLat; ne: LngLat } | null {
  const points = bookedMarkets(campaignId).flatMap((m) => MARKET_SHAPES[m].outline.flat(2))
  if (points.length === 0) return null
  const lngs = points.map((p) => p[0])
  const lats = points.map((p) => p[1])
  return { sw: [Math.min(...lngs), Math.min(...lats)], ne: [Math.max(...lngs), Math.max(...lats)] }
}

/**
 * What to draw right now, and where to point the camera. The native map and the web page both use
 * this, so they behave the same; `move` is only called once the map is `ready`.
 */
export function useFleetMap(
  { dark, selectedId, campaignId, following, me }: OpsMapProps,
  ready: boolean,
  move: (move: CameraMove) => void,
): FleetShapes {
  const t = useNow(FOLLOW_MS / 1000)
  const selected = VEHICLES.find((v) => v.id === selectedId) ?? null
  const pulsing = pulsingAt(t).join("|")

  const moveRef = useRef(move)
  useEffect(() => {
    moveRef.current = move
  })
  // Following waits for a longer move to finish, or it would cut it short.
  const busyUntil = useRef(0)
  const go = useRef((next: CameraMove) => {
    busyUntil.current = Date.now() + FLY_MS
    moveRef.current(next)
  }).current

  useEffect(() => {
    if (ready && selected) go({ kind: "fly", center: poseAt(selected, Date.now() / 1000).position, zoom: 14.5 })
  }, [ready, selected, go])

  useEffect(() => {
    const bounds = campaignId ? campaignBounds(campaignId) : null
    if (ready && bounds && !selected) go({ kind: "fit", ...bounds })
    // Without `selected` in the list: frames the campaign when it's picked, not on the way back from a vehicle
  }, [ready, campaignId, go])

  useEffect(() => {
    if (ready && me) go({ kind: "fly", center: me, zoom: 14 })
  }, [ready, me, go])

  useEffect(() => {
    if (!ready || !following || selected?.status !== "active" || Date.now() < busyUntil.current) return
    moveRef.current({ kind: "follow", center: poseAt(selected, t).position })
  }, [ready, following, selected, t])

  const areas = useMemo(() => zoneShapes(campaignId, pulsing, dark), [campaignId, pulsing, dark])
  const route = useMemo(
    () =>
      collection(selected ? [feature({ type: "LineString", coordinates: routeCoords(selected.corridor) }, {})] : []),
    [selected],
  )
  const vehicles = useMemo(() => vehicleShapes(t, selectedId, campaignId), [t, selectedId, campaignId])
  const meShape = useMemo(() => collection(me ? [feature({ type: "Point", coordinates: me }, {})] : []), [me])
  return { ...areas, route, vehicles, me: meShape }
}

type Expression = unknown[]
export type FleetLayer = {
  id: string
  type: "fill" | "line" | "circle" | "symbol"
  source: keyof FleetShapes
  maxzoom?: number
  /** Layout and paint together, by their MapLibre style names. */
  layout?: Record<string, string | number | boolean | Expression>
  paint: Record<string, string | number | boolean | Expression>
}

const get = (name: string): Expression => ["get", name]
const isBike: Expression = ["==", get("kind"), "bike"]
/** Vehicles shrink towards city zoom, as on the website. */
const byZoom = (far: number, near: number | Expression): Expression => [
  "interpolate", ["linear"], ["zoom"], 11, far, 15, near,
]

/** Brings a taxi to 60 points up close. */
const VEHICLE_SIZE = byZoom(0.156, 0.347)

/** Bottom to top. The website's look, in one list for both kinds of map. */
export function fleetLayers(basemap: BasemapId, dark: boolean): FleetLayer[] {
  const font = BASEMAP_PRESETS[basemap].textFont
  const ink = dark ? "#F9F5EC" : "#1C1A17"
  const halo = dark ? "#11151F" : "#FFFFFF"
  return [
    { id: "zone-fill", type: "fill", source: "zones", paint: { "fill-color": get("color"), "fill-opacity": get("fill") } },
    {
      id: "zone-line",
      type: "line",
      source: "zones",
      paint: { "line-color": get("color"), "line-width": get("width"), "line-opacity": get("line") },
    },
    {
      id: "route",
      type: "line",
      source: "route",
      paint: { "line-color": TERRA, "line-width": 3, "line-opacity": 0.5, "line-dasharray": [1.5, 1.5] },
    },
    {
      id: "zone-name",
      type: "symbol",
      source: "names",
      maxzoom: 15.5,
      layout: { "text-field": get("name"), "text-font": font, "text-size": 11, "text-allow-overlap": true },
      paint: { "text-color": get("color"), "text-halo-color": halo, "text-halo-width": 1.5 },
    },
    {
      id: "vehicle-ring",
      type: "circle",
      source: "vehicles",
      paint: {
        "circle-radius": byZoom(16, ["case", isBike, 20, 34]),
        "circle-color": get("ring"),
        "circle-opacity": ["*", get("ringOpacity"), 0.12],
        "circle-stroke-color": get("ring"),
        "circle-stroke-width": 2,
        "circle-stroke-opacity": get("ringOpacity"),
      },
    },
    {
      id: "vehicle-glow",
      type: "circle",
      source: "vehicles",
      paint: {
        "circle-radius": byZoom(10, 20),
        "circle-color": get("color"),
        "circle-blur": 1,
        "circle-opacity": ["*", get("glow"), get("opacity")],
      },
    },
    {
      id: "vehicle",
      type: "symbol",
      source: "vehicles",
      layout: {
        "icon-image": get("icon"),
        "icon-size": VEHICLE_SIZE,
        "icon-rotate": get("heading"),
        "icon-rotation-alignment": "map",
        "icon-pitch-alignment": "map",
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        // Puts the lit screen, not the middle of the vehicle, on the point.
        "icon-offset": ["case", isBike, ["literal", [0, -27]], ["literal", [0, -8]]],
      },
      paint: { "icon-opacity": ["*", get("sprite"), get("opacity")] },
    },
    {
      id: "vehicle-screen",
      type: "symbol",
      source: "vehicles",
      layout: {
        "icon-image": ["concat", get("kind"), "-screen"],
        "icon-size": VEHICLE_SIZE,
        "icon-rotate": get("heading"),
        "icon-rotation-alignment": "map",
        "icon-pitch-alignment": "map",
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
      paint: { "icon-color": get("color"), "icon-opacity": ["*", get("lit"), get("opacity")] },
    },
    {
      id: "vehicle-label",
      type: "symbol",
      source: "vehicles",
      layout: {
        "text-field": ["step", ["zoom"], get("pinned"), 14, get("label")],
        "text-font": font,
        "text-size": 12,
        "text-anchor": "top",
        "text-offset": ["interpolate", ["linear"], ["zoom"], 11, ["literal", [0, 1.4]], 15, ["literal", [0, 2.6]]],
        "text-allow-overlap": true,
        "text-ignore-placement": true,
      },
      paint: { "text-color": ink, "text-halo-color": halo, "text-halo-width": 2, "text-opacity": get("opacity") },
    },
    {
      id: "me",
      type: "circle",
      source: "me",
      paint: { "circle-radius": 7, "circle-color": "#2F6FDE", "circle-stroke-color": "#FFFFFF", "circle-stroke-width": 3 },
    },
  ]
}
