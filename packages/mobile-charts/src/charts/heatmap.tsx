import { useState } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import { Text, useHideAmounts } from "@workspace/mobile-ui"
import { formatCompact, type HeatCell } from "@workspace/ops-contracts"

import { heatAlpha, withAlpha } from "../color"
import type { ChartPalette } from "../palette"

/**
 * A grid shaded by value. As on the web, a cell's `x` is its row label and `y` its column label
 * (market x time of day). A cell with no data is hatched-looking (dashed outline, no fill) rather than
 * the faintest tint, so "no data" reads differently from "very little". Tap a cell to read its value.
 * Renders nothing when every cell is empty.
 */
export function Heatmap({
  cells,
  rows,
  columns,
  columnHints,
  palette,
  format: formatValue = formatCompact,
  accessibilityLabel,
}: {
  cells: HeatCell[]
  rows: string[]
  columns: string[]
  /** A second line under each column heading, such as the hours it covers. */
  columnHints?: string[]
  palette: ChartPalette
  format?: (value: number) => string
  accessibilityLabel?: string
}) {
  const { hide } = useHideAmounts()
  const format = (value: number) => hide(formatValue(value))
  const [selected, setSelected] = useState<{ row: string; column: string } | null>(null)

  const byKey = new Map(cells.map((c) => [`${c.x}\u0000${c.y}`, c.value]))
  const valueAt = (row: string, column: string) => byKey.get(`${row}\u0000${column}`) ?? null
  const max = Math.max(0, ...cells.map((c) => (c.value !== null && c.value > 0 ? c.value : 0)))
  if (max <= 0 || rows.length === 0 || columns.length === 0) return null

  const tint = palette.series[0] ?? palette.text
  const sel = selected ? { ...selected, value: valueAt(selected.row, selected.column) } : null

  return (
    <View accessibilityRole="image" accessibilityLabel={accessibilityLabel ?? `${rows.length} by ${columns.length} heatmap`}>
      <Text style={[styles.caption, { color: palette.text }]}>
        {sel ? `${sel.row} · ${sel.column}: ${sel.value === null ? "No data" : format(sel.value)}` : "Tap a cell for its value"}
      </Text>
      <View style={styles.line}>
        <View style={styles.rowLabel} />
        {columns.map((c, i) => (
          <View key={c} style={styles.colHead}>
            <Text style={[styles.colLabel, { color: palette.text }]} numberOfLines={1}>
              {c}
            </Text>
            {columnHints ? (
              <Text style={[styles.colLabel, { color: palette.muted }]} numberOfLines={2}>
                {columnHints[i]}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
      {rows.map((row) => (
        <View key={row} style={styles.line}>
          <Text style={[styles.rowLabel, { color: palette.text }]} numberOfLines={1}>
            {row}
          </Text>
          {columns.map((column) => {
            const v = valueAt(row, column)
            return (
              <Pressable
                key={column}
                onPress={() => setSelected({ row, column })}
                style={[
                  styles.cell,
                  v === null
                    ? { borderColor: palette.border, borderStyle: "dashed", borderWidth: 1 }
                    : { backgroundColor: withAlpha(tint, heatAlpha(v, max)) },
                ]}
                accessibilityLabel={`${row}, ${column}: ${v === null ? "no data" : format(v)}`}
              >
                {v === null ? null : (
                  <Text style={[styles.value, { color: palette.text }]} numberOfLines={1}>
                    {format(v)}
                  </Text>
                )}
              </Pressable>
            )
          })}
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  caption: { fontSize: 12, marginBottom: 6 },
  line: { flexDirection: "row", alignItems: "center", gap: 4, marginBottom: 4 },
  rowLabel: { width: 84, fontSize: 12 },
  colHead: { flex: 1, alignSelf: "flex-start" },
  colLabel: { fontSize: 10, textAlign: "center" },
  cell: { flex: 1, height: 44, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  value: { fontSize: 11 },
})
