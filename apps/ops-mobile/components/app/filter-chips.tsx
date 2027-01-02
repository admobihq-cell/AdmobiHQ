import { Chip, EDGE } from "@workspace/mobile-ui"
import * as Haptics from "expo-haptics"
import { Platform, ScrollView } from "react-native"

import { sentence } from "@/lib/sentence"

export type FilterChipOption = {
  key: string
  label: string
}

/** The parts of one screen, or actions, all in view: to filter a list use `FilterMenus`. One row that scrolls past the screen's edge. `embedded` means the parent already has the side padding. */
export function FilterChips({
  options,
  selected,
  onSelect,
  showAll = true,
  embedded = false,
}: {
  options: FilterChipOption[]
  selected: string | null
  onSelect: (key: string | null) => void
  showAll?: boolean
  embedded?: boolean
}) {
  const select = (key: string | null) => {
    if (Platform.OS !== "web") void Haptics.selectionAsync()
    onSelect(key)
  }
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0, flexShrink: 0, marginHorizontal: embedded ? -EDGE : 0 }}
      contentContainerStyle={{ gap: 8, paddingHorizontal: EDGE }}
    >
      {showAll ? <Chip label="All" selected={!selected} onPress={() => select(null)} /> : null}
      {options.map((option) => (
        <Chip
          key={option.key}
          label={sentence(option.label)}
          selected={selected === option.key}
          onPress={() => select(selected === option.key ? null : option.key)}
        />
      ))}
    </ScrollView>
  )
}
