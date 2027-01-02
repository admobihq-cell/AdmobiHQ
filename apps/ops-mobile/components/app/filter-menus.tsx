import { Chip, EDGE } from "@workspace/mobile-ui"
import { useState, type ReactNode } from "react"
import { ScrollView } from "react-native"

import { BottomSheetPicker, type BottomSheetPickerOption } from "@/components/ui/bottom-sheet-picker"

export type FilterMenu = {
  label: string
  options: BottomSheetPickerOption[]
  /** Null is "All". */
  value: string | null
  onChange: (value: string | null) => void
  /** What no choice is called, when "All" doesn't fit. */
  all?: string
}

const ALL = "all"

/** Several filters in one row, each opening its own list. For one short list of choices use `FilterChips`. */
export function FilterMenus({ lead, menus, before, children }: { lead?: FilterMenu; menus: FilterMenu[]; before?: ReactNode; children?: ReactNode }) {
  const [open, setOpen] = useState<string | null>(null)
  const chip = (menu: FilterMenu) => {
    const chosen = menu.value === null ? (menu.all ?? "All") : menu.options.find((o) => o.value === menu.value)?.label
    // A value that isn't one of the options is never called "All".
    return <Chip key={menu.label} menu label={chosen ? `${menu.label}: ${chosen}` : menu.label} selected={menu.value !== null} onPress={() => setOpen(menu.label)} />
  }
  return (
    <>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0, flexShrink: 0, marginHorizontal: -EDGE }}
        contentContainerStyle={{ gap: 8, paddingHorizontal: EDGE }}
        keyboardShouldPersistTaps="handled"
      >
        {lead ? chip(lead) : null}
        {before}
        {menus.map(chip)}
        {children}
      </ScrollView>
      {(lead ? [lead, ...menus] : menus).map((menu) => (
        <BottomSheetPicker
          key={menu.label}
          visible={open === menu.label}
          onClose={() => setOpen(null)}
          title={menu.label}
          options={[{ value: ALL, label: menu.all ?? "All" }, ...menu.options]}
          value={menu.value ?? ALL}
          onSelect={(value) => {
            menu.onChange(value === ALL ? null : value)
            setOpen(null)
          }}
        />
      ))}
    </>
  )
}

/** Newest or oldest first: the `sortDir` to ask the API for, and the chip that flips it. */
export function useOldestFirst() {
  const [oldest, setOldest] = useState(false)
  return {
    sortDir: oldest ? ("asc" as const) : ("desc" as const),
    chip: <Chip label={oldest ? "Oldest first" : "Newest first"} selected={oldest} onPress={() => setOldest(!oldest)} />,
  }
}
