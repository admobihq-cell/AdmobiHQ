import { useState } from "react"
import { Pressable, View } from "react-native"
import { Button, Chip, IconButton, Sheet, Text, radii, type, useUi } from "@workspace/mobile-ui"
import { flightRange } from "@workspace/ops-contracts/campaign-flight"

import { WEEKDAY_LABELS, buildMonthMatrix, monthTitle } from "@/components/calendar/calendar-model"
import { addDays, daysBetween, formatDayHeading, parseDayIso, toDayIso, type DayIso } from "@/lib/campaign-calendar"

const LENGTHS = [
  { label: "1 week", days: 7 },
  { label: "2 weeks", days: 14 },
  { label: "4 weeks", days: 28 },
]

/** Tap the first day, then the last. A length chip fills in the last day from the first. */
export function FlightPickerSheet({
  startsOn,
  endsOn,
  onDone,
  onClose,
}: {
  startsOn: string
  endsOn: string
  onDone: (startsOn: DayIso, endsOn: DayIso) => void
  onClose: () => void
}) {
  const ui = useUi()
  const today = toDayIso(new Date())
  const [start, setStart] = useState<DayIso | null>(startsOn || null)
  const [end, setEnd] = useState<DayIso | null>(endsOn || null)
  const [month, setMonth] = useState(() => {
    const at = parseDayIso(startsOn && startsOn >= today ? startsOn : today)
    return new Date(at.getFullYear(), at.getMonth(), 1)
  })

  function tap(day: DayIso) {
    if (!start || end || day < start) {
      setStart(day)
      setEnd(null)
    } else setEnd(day)
  }
  const shift = (by: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1))
  const length = start && end ? daysBetween(start, end) + 1 : 0

  return (
    <Sheet
      visible
      onClose={onClose}
      title="When should it run?"
      footer={
        <Button
          label={length > 0 ? `Use ${flightRange(start, end)}, ${length} day${length === 1 ? "" : "s"}` : start ? "Now pick the last day" : "Pick the first day"}
          disabled={length === 0}
          onPress={() => start && end && onDone(start, end)}
        />
      }
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <IconButton icon="chevron-left" label="Previous month" size={44} onPress={() => shift(-1)} />
        <Text style={type.card} accessibilityLiveRegion="polite">
          {monthTitle(month)}
        </Text>
        <IconButton icon="chevron-right" label="Next month" size={44} onPress={() => shift(1)} />
      </View>
      <View>
        <View style={{ flexDirection: "row" }}>
          {WEEKDAY_LABELS.map((d) => (
            <Text key={d} style={{ ...type.small, flex: 1, textAlign: "center", color: ui.muted, paddingVertical: 6 }}>
              {d}
            </Text>
          ))}
        </View>
        {buildMonthMatrix(month).map((week) => (
          <View key={week[0]} style={{ flexDirection: "row" }}>
            {week.map((day) => {
              const date = parseDayIso(day)
              if (date.getMonth() !== month.getMonth()) return <View key={day} style={{ flex: 1, height: 44 }} />
              const edge = day === start || day === end
              const inside = !!start && !!end && day > start && day < end
              const past = day < today
              return (
                <Pressable
                  key={day}
                  disabled={past}
                  onPress={() => tap(day)}
                  accessibilityRole="button"
                  accessibilityLabel={formatDayHeading(day)}
                  accessibilityState={{ selected: edge || inside, disabled: past }}
                  style={{ flex: 1, height: 44, paddingVertical: 2 }}
                >
                  <View
                    style={{
                      flex: 1,
                      alignItems: "center",
                      justifyContent: "center",
                      borderRadius: edge ? radii.tile : 0,
                      backgroundColor: edge ? ui.ink : inside ? ui.fill : undefined,
                    }}
                  >
                    <Text
                      style={{ ...type.row, fontWeight: edge ? "700" : "500", color: edge ? ui.onInk : past ? ui.track : ui.text }}
                    >
                      {date.getDate()}
                    </Text>
                  </View>
                </Pressable>
              )
            })}
          </View>
        ))}
      </View>
      {start ? (
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          {LENGTHS.map((l) => (
            <Chip
              key={l.days}
              label={l.label}
              selected={length === l.days}
              onPress={() => setEnd(toDayIso(addDays(parseDayIso(start), l.days - 1)))}
            />
          ))}
        </View>
      ) : null}
    </Sheet>
  )
}
