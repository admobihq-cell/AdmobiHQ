import { Chip, EDGE } from "@workspace/mobile-ui"
import { useEffect, useRef } from "react"
import { ScrollView, View } from "react-native"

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
  // A tab opened by a link may be past the edge, so the selected one is brought into view.
  const scroller = useRef<ScrollView>(null)
  const starts = useRef<Partial<Record<T, number>>>({})
  const reveal = (tab: T) => {
    const x = starts.current[tab]
    if (x !== undefined) scroller.current?.scrollTo({ x: Math.max(0, x - EDGE * 3), animated: true })
  }
  useEffect(() => reveal(value), [value])
  return (
    <ScrollView
      ref={scroller}
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      style={{ flexGrow: 0, marginHorizontal: -EDGE }}
      contentContainerStyle={{ gap: 8, paddingHorizontal: EDGE }}
    >
      {tabs.map((tab) => (
        <View
          key={tab.value}
          onLayout={(e) => {
            starts.current[tab.value] = e.nativeEvent.layout.x
            if (tab.value === value) reveal(value)
          }}
        >
          <Chip
            label={tab.badge ? `${tab.label} · ${tab.badge > 99 ? "99+" : tab.badge}` : tab.label}
            selected={tab.value === value}
            onPress={() => onChange(tab.value)}
          />
        </View>
      ))}
    </ScrollView>
  )
}
