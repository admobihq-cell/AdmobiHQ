import { useRef, useState } from "react"
import { Pressable, ScrollView, StyleSheet, View } from "react-native"
import Svg, { Rect } from "react-native-svg"
import { Text, useHideAmounts } from "@workspace/mobile-ui"
import { formatCompact, toWeekGrid, type DailyPoint } from "@workspace/ops-contracts"

import { withAlpha } from "../color"
import { slotIndexAt } from "../geometry"
import type { ChartPalette } from "../palette"
import { ValueRow } from "./parts"
import { useWidth } from "./use-width"

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
/** Five steps of one colour, as on the web. */
const LEVELS = [0.22, 0.4, 0.58, 0.78, 1]
const LABELS = 34
const GAP = 3

/**
 * One column per week, Monday to Sunday down, shaded by how much happened that day. A day with no data is an outline, not
 * a zero. Tap a day to read it. A long range scrolls sideways and opens on the latest weeks.
 */
export function ActivityGrid({
  points,
  valueKey,
  label,
  palette,
  format: formatValue = formatCompact,
}: {
  points: DailyPoint[]
  valueKey: string
  /** What a square measures: "Cases opened per day". */
  label: string
  palette: ChartPalette
  format?: (value: number) => string
}) {
  const { hide } = useHideAmounts()
  const format = (value: number) => hide(formatValue(value))
  const { width, onLayout } = useWidth()
  const scroll = useRef<ScrollView>(null)
  const [picked, setPicked] = useState<{ week: string; day: number } | null>(null)
  const { weeks, max } = toWeekGrid(points, valueKey)
  if (weeks.length === 0) return null

  // Few weeks get bigger squares; many scroll.
  const pitch = Math.max(20, Math.min(30, Math.floor((width - LABELS) / weeks.length)))
  const size = pitch - GAP
  const tint = palette.series[1] ?? palette.text
  const shade = (value: number) =>
    max <= 0 || value <= 0 ? palette.grid : withAlpha(tint, LEVELS[Math.min(LEVELS.length - 1, Math.floor((value / max) * LEVELS.length))]!)
  const active = weeks.flatMap((w) => w.days).filter((d) => d !== null && d > 0).length

  const week = weeks.find((w) => w.start === picked?.week)
  const value = week && picked ? week.days[picked.day]! : null
  const day =
    week && picked
      ? new Date(Date.parse(`${week.start}T00:00:00Z`) + picked.day * 86_400_000).toLocaleDateString("en-KE", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
      : null

  return (
    <View
      onLayout={onLayout}
      accessibilityRole="image"
      accessibilityLabel={`${label}: ${active} active days over ${weeks.length} weeks${max > 0 ? `, busiest ${format(max)}` : ""}`}
    >
      {day ? <ValueRow title={day} parts={[value === null ? "No data" : format(value)]} palette={palette} /> : <Text style={[styles.hint, { color: palette.muted }]}>Tap a day to read it</Text>}
      <View style={styles.body}>
        <View style={{ width: LABELS }}>
          {WEEKDAYS.map((name) => (
            <View key={name} style={{ height: pitch, justifyContent: "center" }}>
              <Text style={[styles.label, { color: palette.muted }]}>{name}</Text>
            </View>
          ))}
        </View>
        <ScrollView ref={scroll} horizontal showsHorizontalScrollIndicator={false} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
          <View>
            <Svg width={weeks.length * pitch} height={7 * pitch}>
              {weeks.flatMap((w, x) =>
                w.days.map((v, y) => {
                  const on = picked?.week === w.start && picked.day === y
                  return (
                    <Rect
                      key={`${w.start}-${y}`}
                      x={x * pitch + GAP / 2 + 0.5}
                      y={y * pitch + GAP / 2 + 0.5}
                      width={size - 1}
                      height={size - 1}
                      rx={4}
                      fill={v === null ? "none" : shade(v)}
                      stroke={on ? palette.text : v === null ? palette.border : "none"}
                      strokeWidth={on ? 2 : 1}
                    />
                  )
                }),
              )}
            </Svg>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={(e) => {
                const { locationX, locationY } = e.nativeEvent
                setPicked({ week: weeks[slotIndexAt(locationX, weeks.length * pitch, weeks.length)]!.start, day: slotIndexAt(locationY, 7 * pitch, 7) })
              }}
              accessibilityRole="button"
              accessibilityLabel="Tap a day to read its value"
            />
          </View>
        </ScrollView>
      </View>
      <View style={styles.key}>
        <Text style={[styles.label, { color: palette.muted }]}>Less</Text>
        {[palette.grid, ...LEVELS.map((level) => withAlpha(tint, level))].map((color) => (
          <View key={color} style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: color }} />
        ))}
        <Text style={[styles.label, { color: palette.muted }]}>More</Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  body: { flexDirection: "row" },
  hint: { fontSize: 12, marginBottom: 6 },
  label: { fontSize: 11 },
  key: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 4, marginTop: 8 },
})
