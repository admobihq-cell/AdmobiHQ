import { Button, Card, Divided, Icon, Sheet, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import type { ReactNode } from "react"
import { Pressable } from "react-native"

import { sentence } from "@/lib/sentence"

export type BottomSheetPickerOption = { value: string; label: string }

/** The option list behind every picker. The caller owns the trigger and whether it's open. */
export function BottomSheetPicker({
  visible,
  onClose,
  title = "Choose one",
  options,
  value,
  multi = false,
  onSelect,
  doneLabel = "Done",
  footer,
}: {
  visible: boolean
  onClose: () => void
  title?: string
  options: BottomSheetPickerOption[]
  /** The selected value, or all of them when `multi`. */
  value: string | string[]
  multi?: boolean
  onSelect: (value: string) => void
  doneLabel?: string
  /** Something else to do about it, under the options. */
  footer?: ReactNode
}) {
  const ui = useUi()
  const chosen = Array.isArray(value) ? value : value ? [value] : []
  return (
    <Sheet visible={visible} onClose={onClose} title={title} footer={multi ? <Button label={doneLabel} onPress={onClose} /> : footer}>
      <Card flush>
        <Divided>
          {options.map((option) => {
            const selected = chosen.includes(option.value)
            return (
              <Pressable
                key={option.value}
                onPress={() => onSelect(option.value)}
                accessibilityRole={multi ? "checkbox" : "radio"}
                accessibilityState={multi ? { checked: selected } : { selected }}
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
                <Text style={{ ...typeScale.row, flex: 1, fontWeight: selected ? "700" : "500" }}>
                  {option.label || sentence(option.value)}
                </Text>
                {selected ? <Icon name="check" size={18} /> : null}
              </Pressable>
            )
          })}
        </Divided>
      </Card>
    </Sheet>
  )
}
