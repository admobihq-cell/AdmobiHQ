import { Chip, EDGE } from "@workspace/mobile-ui"
import { ScrollView } from "react-native"

/** Views of one screen (Overview, Ledger, Wallets…) as chips that scroll sideways past the screen's edge. */
export function SegmentTabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { value: T; label: string; badge?: number }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      style={{ flexGrow: 0, marginHorizontal: -EDGE }}
      contentContainerStyle={{ gap: 8, paddingHorizontal: EDGE }}
    >
      {tabs.map((tab) => (
        <Chip
          key={tab.value}
          label={tab.badge ? `${tab.label} · ${tab.badge > 99 ? "99+" : tab.badge}` : tab.label}
          selected={tab.value === value}
          onPress={() => onChange(tab.value)}
        />
      ))}
    </ScrollView>
  )
}
