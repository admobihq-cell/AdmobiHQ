import { useState } from "react"
import type { TextInputProps, ViewStyle } from "react-native"
import { Text, TextInput, radii, type as typeScale, useUi, type UiColors } from "@workspace/mobile-ui"

export function Label({ children }: { children: React.ReactNode }) {
  return <Text style={{ ...typeScale.label, marginBottom: 6 }}>{children}</Text>
}

/** The box around anything you type or choose. */
export const inputStyle = (ui: UiColors, { focused = false, error = false } = {}): ViewStyle => ({
  minHeight: 48,
  paddingHorizontal: 14,
  paddingVertical: 12,
  borderRadius: radii.button,
  borderWidth: focused || error ? 2 : 1,
  borderColor: error ? ui.bad : focused ? ui.ink : ui.border,
  backgroundColor: ui.card,
})

export function Field({ onFocus, onBlur, style, error = false, ...props }: TextInputProps & { error?: boolean }) {
  const ui = useUi()
  const [focused, setFocused] = useState(false)
  return (
    <TextInput
      style={[inputStyle(ui, { focused, error }), { fontSize: 16 }, props.multiline ? { minHeight: 112, textAlignVertical: "top" } : null, style]}
      autoCapitalize="none"
      {...props}
      onFocus={(event) => {
        setFocused(true)
        onFocus?.(event)
      }}
      onBlur={(event) => {
        setFocused(false)
        onBlur?.(event)
      }}
    />
  )
}
