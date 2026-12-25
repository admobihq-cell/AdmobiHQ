import { Pressable, View } from "react-native"
import Svg, { Path } from "react-native-svg"
import { withAlpha } from "@workspace/mobile-charts"
import { Card, Text, radii, type, useUi } from "@workspace/mobile-ui"
import {
  CAMPAIGN_MARKETS,
  DAYPARTS,
  DAYPART_HOURS,
  DAYPART_LABELS,
  FOOTFALL_BY_AREA,
  FOOTFALL_LEVELS,
  FOOTFALL_NOTE,
  FOOTFALL_RHYTHM,
  spaceState,
  type Daypart,
  type SlotCell,
} from "@workspace/ops-contracts"

import { useChartPalette } from "@/lib/chart-palette"

const hoursIn = (d: Daypart) => (DAYPART_HOURS[d].to - DAYPART_HOURS[d].from + 24) % 24
const CHART_HEIGHT = 110
const AREA_WIDTH = 92

/**
 * Areas down the side, times of day across the top, shaded by how busy each usually is. Tap a row or
 * column heading to pick it: a campaign runs in every area it picked at every time it picked. A time
 * of day that is full in all the chosen areas can't be picked. Mirrors customer-web's picker.
 */
export function FootfallPicker({
  markets,
  onToggleMarket,
  dayparts,
  onToggleDaypart,
  cells,
  slotSeconds,
}: {
  markets: string[]
  onToggleMarket: (market: string) => void
  dayparts: Daypart[]
  onToggleDaypart: (daypart: Daypart) => void
  cells: SlotCell[] | undefined
  slotSeconds: number
}) {
  const ui = useUi()
  const palette = useChartPalette()
  const isFull = (d: Daypart) =>
    markets.length > 0 && markets.every((m) => spaceState(cells, m, d, slotSeconds) === "full")

  const heading = (on: boolean, pressed: boolean, off = false) => ({
    minHeight: 44,
    justifyContent: "center" as const,
    paddingHorizontal: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: on ? ui.ink : ui.border,
    backgroundColor: on ? ui.ink : ui.card,
    opacity: off ? 0.5 : pressed ? 0.85 : 1,
  })

  return (
    <>
      <Card>
        <Text style={type.card} accessibilityRole="header">
          Areas and times
        </Text>
        <Text style={{ ...type.meta, color: ui.muted }}>
          Tap an area or a time of day to pick it. Shading shows a typical weekday. {FOOTFALL_NOTE}.
        </Text>
        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: "row", gap: 4 }}>
            <View style={{ width: AREA_WIDTH }} />
            {DAYPARTS.map((d) => {
              const on = dayparts.includes(d)
              const full = isFull(d)
              // A full one that's already picked can still be taken off.
              const off = full && !on
              return (
                <Pressable
                  key={d}
                  disabled={off}
                  onPress={() => onToggleDaypart(d)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on, disabled: off }}
                  accessibilityLabel={`${DAYPART_LABELS[d]}, ${DAYPART_HOURS[d].label}${full ? ", fully booked" : ""}`}
                  style={({ pressed }) => ({ ...heading(on, pressed, off), flex: 1, alignItems: "center", paddingHorizontal: 2 })}
                >
                  <Text style={{ ...type.meta, fontWeight: "700", color: on ? ui.onInk : ui.text }} numberOfLines={1} adjustsFontSizeToFit>
                    {DAYPART_LABELS[d]}
                  </Text>
                  {full ? (
                    <Text style={{ ...type.meta, color: on ? ui.onInk : ui.muted }}>Full</Text>
                  ) : null}
                </Pressable>
              )
            })}
          </View>
          {CAMPAIGN_MARKETS.map((market) => {
            const picked = markets.includes(market)
            return (
              <View key={market} style={{ flexDirection: "row", gap: 4 }}>
                <Pressable
                  onPress={() => onToggleMarket(market)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: picked }}
                  accessibilityLabel={market}
                  style={({ pressed }) => ({ ...heading(picked, pressed), width: AREA_WIDTH })}
                >
                  <Text style={{ ...type.meta, fontWeight: "700", color: picked ? ui.onInk : ui.text }} numberOfLines={1} adjustsFontSizeToFit>
                    {market}
                  </Text>
                </Pressable>
                {DAYPARTS.map((d) => {
                  const level = FOOTFALL_BY_AREA[market][d]
                  const chosen = picked && dayparts.includes(d)
                  const space = picked ? spaceState(cells, market, d, slotSeconds) : "unknown"
                  return (
                    <View
                      key={d}
                      accessible
                      accessibilityLabel={`${market}, ${DAYPART_LABELS[d]}: usually ${FOOTFALL_LEVELS[level].toLowerCase()}${
                        space === "full" ? ", fully booked" : space === "some_days_full" ? ", some days full" : ""
                      }`}
                      style={{
                        flex: 1,
                        alignItems: "center",
                        justifyContent: "center",
                        borderRadius: 8,
                        borderWidth: chosen ? 2 : 0,
                        borderColor: ui.ink,
                        backgroundColor: withAlpha(palette.series[0]!, 0.08 + level * 0.14),
                      }}
                    >
                      <Text style={{ ...type.meta, color: ui.text }} numberOfLines={1}>
                        {FOOTFALL_LEVELS[level]}
                      </Text>
                      {space === "full" || space === "some_days_full" ? (
                        <Text style={{ ...type.meta, fontWeight: "700", color: ui.text }} numberOfLines={1} adjustsFontSizeToFit>
                          {space === "full" ? "Full" : "Part full"}
                        </Text>
                      ) : null}
                    </View>
                  )
                })}
              </View>
            )
          })}
        </View>
        <Text style={{ ...type.meta, color: ui.muted }}>
          {DAYPARTS.map((d) => `${DAYPART_LABELS[d]} ${DAYPART_HOURS[d].label}`).join(" · ")}
        </Text>
      </Card>

      <Card>
        <Text style={type.card} accessibilityRole="header">
          Who is out, hour by hour
        </Text>
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel="Commuters peak around 8 am and 5 to 6 pm, shoppers from midday to 6 pm, and nightlife from 8 pm to midnight."
        >
          <View style={{ height: CHART_HEIGHT }}>
            <View style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, flexDirection: "row", gap: 2 }}>
              {DAYPARTS.map((d) => (
                <View
                  key={d}
                  style={{
                    flex: hoursIn(d),
                    borderRadius: radii.button,
                    backgroundColor: dayparts.includes(d) ? withAlpha(palette.series[0]!, 0.12) : ui.track,
                  }}
                />
              ))}
            </View>
            <Svg width="100%" height={CHART_HEIGHT} viewBox="0 0 24 100" preserveAspectRatio="none">
              {FOOTFALL_RHYTHM.map((line, i) => (
                <Path
                  key={line.key}
                  d={line.hours.map((v, h) => `${h === 0 ? "M" : "L"}${h + 0.5} ${96 - v * 0.9}`).join(" ")}
                  stroke={palette.series[i]}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                  fill="none"
                />
              ))}
            </Svg>
          </View>
          <View style={{ flexDirection: "row", gap: 2, marginTop: 4 }}>
            {DAYPARTS.map((d) => (
              <Text key={d} style={{ ...type.meta, flex: hoursIn(d), color: ui.muted }} numberOfLines={1}>
                {DAYPART_LABELS[d]}
              </Text>
            ))}
          </View>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
          {FOOTFALL_RHYTHM.map((line, i) => (
            <View key={line.key} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <View style={{ width: 16, height: 2, backgroundColor: palette.series[i] }} />
              <Text style={type.meta}>{line.label}</Text>
            </View>
          ))}
        </View>
        <Text style={{ ...type.meta, color: ui.muted }}>{FOOTFALL_NOTE}.</Text>
      </Card>
    </>
  )
}
