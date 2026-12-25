import { View } from "react-native"
import { IconButton, Text, type } from "@workspace/mobile-ui"

/** Small moves while the number is small, bigger ones as it grows. */
const stepFor = (n: number) => (n < 20 ? 1 : n < 50 ? 5 : 10)

export function Stepper({
  label,
  value,
  min,
  max,
  onChange,
  step,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (next: number) => void
  step?: number
}) {
  const down = Math.max(min, value - (step ?? stepFor(value - 1)))
  const up = Math.min(max, value + (step ?? stepFor(value)))
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Text style={{ ...type.body, fontSize: 15, flex: 1 }}>{label}</Text>
      <View style={{ opacity: value <= min ? 0.4 : 1 }}>
        <IconButton icon="minus" size={44} label={`Fewer: ${label}`} onPress={() => onChange(down)} />
      </View>
      <Text style={{ ...type.section, minWidth: 48, textAlign: "center" }} accessibilityLiveRegion="polite">
        {value}
      </Text>
      <View style={{ opacity: value >= max ? 0.4 : 1 }}>
        <IconButton icon="plus" size={44} label={`More: ${label}`} onPress={() => onChange(up)} />
      </View>
    </View>
  )
}
