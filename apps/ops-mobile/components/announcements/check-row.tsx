import { Icon, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { Pressable, View } from "react-native"

/** One thing to tick, or one of a few to choose between when `radio`. Goes inside a flush card. */
export function CheckRow({
  label,
  detail,
  checked,
  radio = false,
  disabled = false,
  onPress,
}: {
  label: string
  detail?: string
  checked: boolean
  radio?: boolean
  disabled?: boolean
  onPress: () => void
}) {
  const ui = useUi()
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={radio ? "radio" : "checkbox"}
      accessibilityState={{ checked, disabled }}
      accessibilityLabel={label}
      accessibilityHint={detail}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        minHeight: 52,
        paddingHorizontal: 14,
        paddingVertical: 8,
        opacity: disabled ? 0.45 : 1,
        backgroundColor: pressed ? ui.hairline : undefined,
      })}
    >
      <View style={{ flex: 1 }}>
        <Text style={typeScale.row}>{label}</Text>
        {detail ? <Text style={{ ...typeScale.meta, color: ui.muted }}>{detail}</Text> : null}
      </View>
      <Icon name={radio ? (checked ? "check-circle" : "circle") : checked ? "check-square" : "square"} size={22} color={checked ? ui.text : ui.faint} />
    </Pressable>
  )
}
