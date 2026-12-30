import { Icon, Sheet, Text, radii, type as typeScale, useUi } from "@workspace/mobile-ui"
import { formatDate, nairobiDay, shiftMonth } from "@workspace/ops-contracts"
import { useState } from "react"
import { Pressable, View } from "react-native"

import { MonthStepper } from "@/components/finances/month-stepper"
import { Label, inputStyle } from "@/components/ui"

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

/** The month as weeks from Monday, `null` for the days that belong to its neighbours. */
function weeksOf(month: string): (string | null)[][] {
  const first = new Date(`${month}-01T00:00:00Z`)
  const count = new Date(Date.parse(`${shiftMonth(month, 1)}-01T00:00:00Z`) - 86_400_000).getUTCDate()
  const lead = (first.getUTCDay() + 6) % 7
  const cells = [...Array<null>(lead).fill(null), ...Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)]
  return Array.from({ length: Math.ceil(cells.length / 7) }, (_, w) => Array.from({ length: 7 }, (_, d) => cells[w * 7 + d] ?? null))
}

/** One day, `YYYY-MM-DD`, picked from a calendar. */
export function DateField({
  label,
  value,
  onChange,
  min,
  error,
  disabled = false,
}: {
  label: string
  /** Empty until one is picked. */
  value: string
  onChange: (day: string) => void
  /** The earliest day that can be picked. */
  min?: string
  error?: string
  disabled?: boolean
}) {
  const ui = useUi()
  const [open, setOpen] = useState(false)
  const opensOn = () => (value || min || nairobiDay(new Date())).slice(0, 7)
  const [month, setMonth] = useState(opensOn)
  return (
    <View>
      <Label>{label}</Label>
      <Pressable
        onPress={() => {
          setMonth(opensOn())
          setOpen(true)
        }}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value ? formatDate(value) : "not chosen"}`}
        style={{ ...inputStyle(ui, { error: !!error }), flexDirection: "row", alignItems: "center", gap: 8 }}
      >
        <Text style={{ fontSize: 16, flex: 1, color: value ? ui.text : ui.muted }}>{value ? formatDate(value) : "Choose"}</Text>
        <Icon name="calendar" size={18} color={ui.muted} />
      </Pressable>
      {error ? <Text style={{ ...typeScale.meta, color: ui.bad, marginTop: 4 }}>{error}</Text> : null}
      <Sheet visible={open} onClose={() => setOpen(false)} title={label}>
        <MonthStepper month={month} onChange={setMonth} />
        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: "row" }}>
            {DAYS.map((day) => (
              <Text key={day} style={{ ...typeScale.meta, flex: 1, textAlign: "center", color: ui.muted }}>
                {day}
              </Text>
            ))}
          </View>
          {weeksOf(month).map((week, w) => (
            <View key={w} style={{ flexDirection: "row" }}>
              {week.map((day, d) => {
                if (!day) return <View key={d} style={{ flex: 1, height: 44 }} />
                const on = day === value
                const off = min !== undefined && day < min
                return (
                  <Pressable
                    key={d}
                    disabled={off}
                    onPress={() => {
                      onChange(day)
                      setOpen(false)
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={formatDate(day)}
                    accessibilityState={{ selected: on, disabled: off }}
                    style={({ pressed }) => ({ flex: 1, height: 44, borderRadius: radii.compact, alignItems: "center", justifyContent: "center", backgroundColor: on ? ui.ink : pressed ? ui.fill : undefined })}
                  >
                    <Text style={{ ...typeScale.body, fontWeight: on ? "700" : "500", color: on ? ui.onInk : off ? ui.faint : ui.text }}>{Number(day.slice(8))}</Text>
                  </Pressable>
                )
              })}
            </View>
          ))}
        </View>
      </Sheet>
    </View>
  )
}
