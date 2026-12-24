import {
  Camera,
  CircleLayer,
  FillLayer,
  LineLayer,
  MapView,
  ShapeSource,
  SymbolLayer,
} from "@maplibre/maplibre-react-native"
import { StyleSheet } from "react-native"

import {
  MAP_FONT,
  SAMPLE_PLAYS,
  SAMPLE_ROUTES,
  areaLabels,
  areaShapes,
  mapBounds,
  mapColors,
  mapStyleUrl,
  type CoverageMapProps,
} from "@/components/maps/map-data"

export function CustomerMapNative({ running, layers, dark }: CoverageMapProps) {
  const c = mapColors(dark)
  const { sw, ne } = mapBounds(running)
  return (
    <MapView
      style={StyleSheet.absoluteFill}
      mapStyle={mapStyleUrl(dark)}
      logoEnabled={false}
      attributionPosition={{ bottom: 28, right: 8 }}
      compassEnabled={false}
    >
      <Camera
        defaultSettings={{
          bounds: { sw, ne, paddingTop: 120, paddingBottom: 60, paddingLeft: 32, paddingRight: 32 },
        }}
      />
      {layers.coverage ? (
        <ShapeSource id="areas" shape={areaShapes(running)}>
          <FillLayer id="area-fill" filter={["==", ["get", "on"], true]} style={{ fillColor: c.area, fillOpacity: 0.22 }} />
          <LineLayer id="area-line" filter={["==", ["get", "on"], true]} style={{ lineColor: c.area, lineWidth: 2 }} />
          <LineLayer
            id="other-line"
            filter={["==", ["get", "on"], false]}
            style={{ lineColor: c.other, lineWidth: 1.5, lineDasharray: [3, 3] }}
          />
        </ShapeSource>
      ) : null}
      {layers.routes ? (
        <ShapeSource id="routes" shape={SAMPLE_ROUTES}>
          <LineLayer id="route-line" style={{ lineColor: c.route, lineWidth: 4, lineCap: "round", lineJoin: "round" }} />
        </ShapeSource>
      ) : null}
      {layers.plays ? (
        <ShapeSource id="plays" shape={SAMPLE_PLAYS}>
          <CircleLayer
            id="play-dot"
            style={{ circleRadius: 6, circleColor: c.route, circleStrokeColor: c.halo, circleStrokeWidth: 2 }}
          />
        </ShapeSource>
      ) : null}
      {layers.coverage ? (
        <ShapeSource id="labels" shape={areaLabels(running)}>
          <SymbolLayer
            id="area-name"
            style={{
              textField: ["get", "name"],
              textFont: MAP_FONT,
              textSize: 14,
              textAllowOverlap: true,
              textColor: ["case", ["get", "on"], c.areaText, c.other],
              textHaloColor: c.halo,
              textHaloWidth: 1.5,
            }}
          />
        </ShapeSource>
      ) : null}
    </MapView>
  )
}
