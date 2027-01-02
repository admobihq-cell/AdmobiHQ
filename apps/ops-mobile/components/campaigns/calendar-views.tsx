import { Divided, Row, Text, radii, toneColors, type as typeScale, useUi, type Tone } from "@workspace/mobile-ui"
import { formatDate } from "@workspace/ops-contracts"
import { Pressable, View } from "react-native"

import { fillLabel, weekdayIndex, type DaySummary } from "@/lib/calendar-days"

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

/** Green has room, amber is nearly or quite full, red is oversold. The words say it too. */
function fillTone({ share, oversold }: DaySummary): Tone {
  if (oversold) return "bad"
  if (share === null) return "neutral"
  return share >= 0.8 ? "review" : "good"
}

const running = (n: number) => `${n} ${n === 1 ? "campaign" : "campaigns"}`
const spoken = (d: DaySummary) => {
  const label = fillLabel(d)
  return label === null ? "No screen hours set" : label === "Over" ? "Oversold" : label === "Full" ? "Full" : `${label} sold`
}

type Props = { days: DaySummary[]; today: string; onOpen: (day: string) => void }

/** A month of days, each with how much of its space is sold and how many campaigns run. */
export function MonthView({ days, today, onOpen }: Props) {
  const ui = useUi()
  const cells: (DaySummary | null)[] = [...Array<null>(weekdayIndex(days[0]!.day)).fill(null), ...days]
  while (cells.length % 7 !== 0) cells.push(null)
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7))
  return (
    <View style={{ paddingHorizontal: 10, paddingBottom: 14, gap: 4 }}>
      <View style={{ flexDirection: "row", gap: 4 }}>
        {WEEKDAYS.map((label) => (
          <Text key={label} style={{ ...typeScale.small, flex: 1, textAlign: "center", color: ui.muted }}>
            {label}
          </Text>
        ))}
      </View>
      {weeks.map((week, i) => (
        <View key={i} style={{ flexDirection: "row", gap: 4 }}>
          {week.map((d, j) => {
            if (!d) return <View key={j} style={{ flex: 1 }} />
            const tone = toneColors(ui, fillTone(d))
            return (
              <Pressable
                key={d.day}
                onPress={() => onOpen(d.day)}
                accessibilityRole="button"
                accessibilityLabel={`${formatDate(d.day)}${d.day === today ? ", today" : ""}. ${spoken(d)}. ${running(d.campaigns)}`}
                style={({ pressed }) => ({
                  flex: 1,
                  minHeight: 58,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: radii.tile,
                  backgroundColor: tone.bg,
                  borderWidth: 2,
                  borderColor: d.day === today ? ui.ink : "transparent",
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Text style={{ ...typeScale.label, color: ui.text }}>{Number(d.day.slice(8))}</Text>
                <Text numberOfLines={1} style={{ ...typeScale.small, fontSize: 11, lineHeight: 14, color: tone.fg }}>
                  {fillLabel(d) ?? "–"}
                </Text>
                <Text numberOfLines={1} style={{ ...typeScale.small, fontSize: 11, lineHeight: 14, color: ui.muted }}>
                  {d.campaigns > 0 ? `${d.campaigns} ad${d.campaigns === 1 ? "" : "s"}` : " "}
                </Text>
              </Pressable>
            )
          })}
        </View>
      ))}
      <Text style={{ ...typeScale.meta, color: ui.muted, paddingHorizontal: 4, paddingTop: 6 }}>
        The share of each day&apos;s space that is sold or held. “–” means no screen hours are set. Tap a day to open it.
      </Text>
    </View>
  )
}

/** Seven days in a list. */
export function WeekView({ days, today, onOpen }: Props) {
  return (
    <Divided>
      {days.map((d) => (
        <Row
          key={d.day}
          title={`${WEEKDAYS[weekdayIndex(d.day)]} ${formatDate(d.day)}${d.day === today ? " · Today" : ""}`}
          detail={`${spoken(d)} · ${running(d.campaigns)}`}
          detailTone={d.oversold ? "bad" : undefined}
          onPress={() => onOpen(d.day)}
        />
      ))}
    </Divided>
  )
}
