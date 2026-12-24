import { IconButton, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { shiftMonth } from "@workspace/ops-contracts"
import { View } from "react-native"

export const monthName = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-KE", { month: "long", year: "numeric", timeZone: "UTC" })

/** One month at a time, `YYYY-MM`, with a line about it. */
export function MonthStepper({ month, onChange, detail, disabled = false }: { month: string; onChange: (month: string) => void; detail?: string; disabled?: boolean }) {
  const ui = useUi()
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 }}>
      <IconButton icon="chevron-left" label="Previous month" disabled={disabled} onPress={() => onChange(shiftMonth(month, -1))} />
      <View style={{ flex: 1, alignItems: "center" }} accessibilityLiveRegion="polite">
        <Text style={typeScale.card} accessibilityRole="header">
          {monthName(month)}
        </Text>
        {detail ? <Text style={{ ...typeScale.meta, color: ui.muted }}>{detail}</Text> : null}
      </View>
      <IconButton icon="chevron-right" label="Next month" disabled={disabled} onPress={() => onChange(shiftMonth(month, 1))} />
    </View>
  )
}
