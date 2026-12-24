import { ScrollView } from "react-native"
import { Chip, EDGE } from "@workspace/mobile-ui"

/** One choice from a few, in a row that scrolls to the screen's edges. */
export function ChipRow<T extends string>({
  items,
  value,
  onChange,
}: {
  items: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginHorizontal: -EDGE, flexGrow: 0 }}
      contentContainerStyle={{ paddingHorizontal: EDGE, gap: 8 }}
    >
      {items.map((item) => (
        <Chip key={item.value} label={item.label} selected={item.value === value} onPress={() => onChange(item.value)} />
      ))}
    </ScrollView>
  )
}
