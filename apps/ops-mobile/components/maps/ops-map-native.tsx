import { NAIROBI_CENTER, NAIROBI_DEFAULT_ZOOM, resolveBasemapStyleUrl } from "@workspace/geo"
import {
  Camera,
  CircleLayer,
  FillExtrusionLayer,
  FillLayer,
  Images,
  LineLayer,
  MapView,
  ShapeSource,
  SymbolLayer,
  type CameraRef,
} from "@maplibre/maplibre-react-native"
import { useMemo, useRef, useState, type ComponentType } from "react"
import { StyleSheet, View } from "react-native"

import {
  FLY_MS,
  FOLLOW_MS,
  SCREEN_IMAGES,
  VEHICLE_IMAGES,
  fleetLayers,
  useFleetMap,
  type FleetLayer,
  type FleetShapes,
  type OpsMapProps,
} from "@/components/maps/fleet-map-model"

const IMAGES = {
  ...VEHICLE_IMAGES,
  ...Object.fromEntries(Object.entries(SCREEN_IMAGES).map(([id, source]) => [id, { source, sdf: true }])),
}

type LayerProps = { id: string; sourceID: string; maxZoomLevel?: number; style: object }
const LAYERS = {
  fill: FillLayer,
  line: LineLayer,
  circle: CircleLayer,
  symbol: SymbolLayer,
} as unknown as Record<FleetLayer["type"], ComponentType<LayerProps>>

/** The native map takes the same style names, in camel case and all together. */
const nativeStyle = (layer: FleetLayer) =>
  Object.fromEntries(
    Object.entries({ ...layer.layout, ...layer.paint }).map(([name, value]) => [
      name.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase()),
      value,
    ]),
  )

export function OpsMapNative(props: OpsMapProps) {
  const { basemap, dark, onSelect, onDrag } = props
  const camera = useRef<CameraRef>(null)
  const zoom = useRef(NAIROBI_DEFAULT_ZOOM)
  // Any camera move cancels a drag that has just begun, so following waits while the map is held.
  const held = useRef(false)
  const [ready, setReady] = useState(false)
  const shapes = useFleetMap(props, ready, (move) => {
    if (move.kind === "fit") return camera.current?.fitBounds(move.ne, move.sw, 32, FLY_MS)
    if (move.kind === "follow") {
      if (held.current) return
      return camera.current?.setCamera({
        centerCoordinate: move.center,
        animationDuration: FOLLOW_MS,
        animationMode: "linearTo",
      })
    }
    camera.current?.setCamera({
      centerCoordinate: move.center,
      zoomLevel: Math.max(zoom.current, move.zoom),
      animationDuration: FLY_MS,
      animationMode: "flyTo",
    })
  })
  const layers = useMemo(
    () => fleetLayers(basemap, dark).map((layer) => ({ layer, style: nativeStyle(layer) })),
    [basemap, dark],
  )

  return (
    <View
      style={StyleSheet.absoluteFill}
      onTouchStart={() => {
        held.current = true
      }}
      onTouchEnd={() => {
        held.current = false
      }}
      onTouchCancel={() => {
        held.current = false
      }}
    >
    <MapView
      style={StyleSheet.absoluteFill}
      mapStyle={resolveBasemapStyleUrl(basemap, dark)}
      logoEnabled={false}
      compassEnabled={false}
      attributionPosition={{ bottom: 8, right: 8 }}
      onDidFinishLoadingStyle={() => setReady(true)}
      onPress={() => onSelect(null)}
      onRegionWillChange={({ properties }) => {
        if (properties.isUserInteraction) onDrag()
      }}
      onRegionDidChange={({ properties }) => {
        zoom.current = properties.zoomLevel
      }}
    >
      <Camera
        ref={camera}
        defaultSettings={{
          centerCoordinate: NAIROBI_CENTER,
          zoomLevel: NAIROBI_DEFAULT_ZOOM,
          pitch: basemap === "streets3d" ? 52 : 0,
        }}
      />
      <Images images={IMAGES} />

      {basemap === "streets3d" ? (
        <FillExtrusionLayer
          id="buildings-3d"
          sourceID="openmaptiles"
          sourceLayerID="building"
          style={{
            fillExtrusionColor: dark ? "#4a4654" : "#c8c2b8",
            fillExtrusionHeight: ["coalesce", ["get", "render_height"], ["get", "height"], 12],
            fillExtrusionBase: ["coalesce", ["get", "render_min_height"], ["get", "min_height"], 0],
            fillExtrusionOpacity: 0.7,
          }}
        />
      ) : null}

      {(Object.keys(shapes) as (keyof FleetShapes)[]).map((id) => (
        <ShapeSource
          key={id}
          id={id}
          shape={shapes[id]}
          hitbox={{ width: 44, height: 44 }}
          onPress={
            id === "vehicles"
              ? ({ features }) => onSelect((features[0]?.properties?.id as string | undefined) ?? null)
              : undefined
          }
        />
      ))}
      {layers.map(({ layer, style }) => (
        <LayerOf key={layer.id} layer={layer} style={style} />
      ))}
    </MapView>
    </View>
  )
}

function LayerOf({ layer, style }: { layer: FleetLayer; style: object }) {
  const Layer = LAYERS[layer.type]
  return <Layer id={layer.id} sourceID={layer.source} maxZoomLevel={layer.maxzoom} style={style} />
}
