import { Icon, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { useState } from "react"
import { Pressable, View } from "react-native"

import { Label, inputStyle } from "@/components/ui"
import { BottomSheetPicker, type BottomSheetPickerOption } from "@/components/ui/bottom-sheet-picker"

/** A label and a tap-to-choose row that opens the shared bottom-sheet option list. */
export function PickerField({
  label,
  title,
  placeholder,
  options,
  value,
  onSelect,
  disabled,
}: {
  label: string
  title?: string
  placeholder: string
  options: BottomSheetPickerOption[]
  value: string
  onSelect: (value: string) => void
  disabled?: boolean
}) {
  const ui = useUi()
  const [open, setOpen] = useState(false)
  const selected = options.find((option) => option.value === value)
  return (
    <View>
      <Label>{label}</Label>
      <Pressable
        style={{ ...inputStyle(ui), flexDirection: "row", alignItems: "center", gap: 8, opacity: disabled ? 0.45 : 1 }}
        onPress={() => setOpen(true)}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selected?.label ?? placeholder}`}
      >
        <Text style={{ ...typeScale.body, fontSize: 16, flex: 1, color: selected ? ui.text : ui.muted }} numberOfLines={1}>
          {selected?.label ?? placeholder}
        </Text>
        <Icon name="chevron-down" size={18} color={ui.muted} />
      </Pressable>
      <BottomSheetPicker
        visible={open}
        onClose={() => setOpen(false)}
        title={title ?? label}
        options={options}
        value={value}
        onSelect={(next) => {
          onSelect(next)
          setOpen(false)
        }}
      />
    </View>
  )
}
