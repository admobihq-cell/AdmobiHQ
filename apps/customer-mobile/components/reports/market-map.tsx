import { MARKET_ANCHORS, MARKET_KEYS, NAIROBI_CORRIDORS, marketCircle, type LngLat } from "@workspace/geo"
import { familyFor, radii, useUi } from "@workspace/mobile-ui"
import type { NamedValue } from "@workspace/ops-contracts"
import { compactOrDash } from "@workspace/ops-contracts/report-format"
import { View } from "react-native"
import Svg, { Path, Text as SvgText } from "react-native-svg"

import { useChartPalette } from "@/lib/chart-palette"

const PAD = 0.006
const points = MARKET_KEYS.flatMap((key) => marketCircle(key))
const west = Math.min(...points.map((p) => p[0])) - PAD
const east = Math.max(...points.map((p) => p[0])) + PAD
// Room for the name under the lowest area.
const south = Math.min(...points.map((p) => p[1])) - PAD * 1.6
const north = Math.max(...points.map((p) => p[1])) + PAD
const WIDTH = 320
// Nairobi sits on the equator, so a degree is the same length both ways.
const SCALE = WIDTH / (east - west)
const HEIGHT = (north - south) * SCALE

const x = (p: LngLat) => (p[0] - west) * SCALE
const y = (p: LngLat) => (north - p[1]) * SCALE
const path = (line: LngLat[]) => line.map((p, i) => `${i ? "L" : "M"}${x(p).toFixed(1)} ${y(p).toFixed(1)}`).join("")

/** The campaign areas, darker where more people saw the ads, over the main roads. A drawing, so it needs no map tiles. */
export function MarketMap({ markets }: { markets: NamedValue[] }) {
  const ui = useUi()
  const hue = useChartPalette().series[0]!
  const value = (name: string) => markets.find((m) => m.name === name)?.value ?? 0
  const max = Math.max(0, ...markets.map((m) => m.value))
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Map of areas by estimated impressions. ${MARKET_KEYS.map((name) => `${name} ${compactOrDash(value(name) || null)}`).join(", ")}`}
      style={{ borderRadius: radii.tile, overflow: "hidden", backgroundColor: ui.fill }}
    >
      <Svg width="100%" style={{ aspectRatio: WIDTH / HEIGHT }} viewBox={`0 0 ${WIDTH} ${HEIGHT}`}>
        {NAIROBI_CORRIDORS.map((road) => (
          <Path key={road.id} d={path(road.coordinates)} stroke={ui.faint} strokeWidth={1.5} strokeOpacity={0.5} fill="none" />
        ))}
        {MARKET_KEYS.map((name) => (
          <Path
            key={name}
            d={`${path(marketCircle(name))}Z`}
            fill={hue}
            fillOpacity={max > 0 ? 0.12 + (value(name) / max) * 0.68 : 0.08}
            stroke={hue}
            strokeWidth={1.5}
          />
        ))}
        {MARKET_KEYS.map((name) => {
          const { center } = MARKET_ANCHORS[name]
          const lowest = Math.max(...marketCircle(name).map(y))
          return (
            <SvgText
              key={name}
              x={x(center)}
              y={lowest + 13}
              textAnchor="middle"
              fontSize={11}
              fontFamily={familyFor({ display: false, weight: 700 })}
              fill={ui.text}
            >
              {name}
            </SvgText>
          )
        })}
      </Svg>
    </View>
  )
}
