import { useState, type ReactNode } from "react"
import { Pressable, ScrollView } from "react-native"

import { Sheet } from "./chrome"
import { Chip, Icon } from "./controls"
import { Card, Divided } from "./surfaces"
import { Text } from "./text"
import { useUi } from "./theme"
import { EDGE, type } from "./tokens"

/** Chips in a row that scrolls to the screen's edges. */
export function ChipScroll({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginHorizontal: -EDGE, flexGrow: 0 }}
      contentContainerStyle={{ paddingHorizontal: EDGE, gap: 8 }}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  )
}

/** One choice from a list, as a dropdown: the chip says what is chosen and opens the rest. Put several in a `ChipScroll`. */
export function SelectChip<T extends string>({
  title,
  showTitle = false,
  options,
  value,
  onChange,
  usual,
}: {
  /** Heads the list. */
  title: string
  /** Also on the chip, where the choice alone doesn't say what it filters: "Area: All". */
  showTitle?: boolean
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
  /** The value that filters nothing. Any other turns the chip dark. Leave it out for a period or an order. */
  usual?: T
}) {
  const ui = useUi()
  const [open, setOpen] = useState(false)
  const chosen = options.find((o) => o.value === value)?.label
  return (
    <>
      <Chip
        menu
        label={!chosen ? title : showTitle ? `${title}: ${chosen}` : chosen}
        selected={usual !== undefined && value !== usual}
        onPress={() => setOpen(true)}
      />
      <Sheet visible={open} onClose={() => setOpen(false)} title={title}>
        <Card flush>
          <Divided>
            {options.map((o) => (
              <Pressable
                key={o.value}
                onPress={() => {
                  setOpen(false)
                  onChange(o.value)
                }}
                accessibilityRole="radio"
                accessibilityState={{ selected: o.value === value }}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  minHeight: 48,
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                  backgroundColor: pressed ? ui.hairline : undefined,
                })}
              >
                <Text style={{ ...type.row, flex: 1, fontWeight: o.value === value ? "700" : "500" }}>{o.label}</Text>
                {o.value === value ? <Icon name="check" size={18} /> : null}
              </Pressable>
            ))}
          </Divided>
        </Card>
      </Sheet>
    </>
  )
}
