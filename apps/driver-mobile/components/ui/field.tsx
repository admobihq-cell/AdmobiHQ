import type { ReactNode } from "react"
import { View, type TextInputProps } from "react-native"
import { Text, TextInput, radii, type, useUi } from "@workspace/mobile-ui"

/** A labelled text field, with its problem or a hint underneath. */
export function Field({
  label,
  hint,
  problem,
  children,
  ...input
}: { label: string; hint?: string; problem?: string | null; children?: ReactNode } & TextInputProps) {
  const ui = useUi()
  const note = problem ?? hint
  const off = input.editable === false
  return (
    <View style={{ gap: 8 }}>
      <Text style={type.label}>{label}</Text>
      {children ?? (
        <TextInput
          accessibilityLabel={label}
          accessibilityHint={note}
          placeholderTextColor={ui.muted}
          {...input}
          style={[
            {
              minHeight: input.multiline ? 120 : 56,
              paddingHorizontal: 14,
              paddingVertical: input.multiline ? 14 : 0,
              textAlignVertical: input.multiline ? "top" : "center",
              fontSize: 17,
              borderRadius: radii.button,
              borderWidth: 1,
              borderColor: problem ? ui.bad : ui.border,
              backgroundColor: off ? ui.fill : ui.card,
              color: ui.text,
            },
            input.style,
          ]}
        />
      )}
      {note ? (
        <Text
          style={{ ...type.meta, color: problem ? ui.onBadSoft : ui.muted }}
          accessibilityLiveRegion={problem ? "polite" : "none"}
        >
          {note}
        </Text>
      ) : null}
    </View>
  )
}
