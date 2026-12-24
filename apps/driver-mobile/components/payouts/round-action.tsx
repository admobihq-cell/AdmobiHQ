import { Pressable, View } from "react-native"
import { Icon, Text, radii, type, useUi, type IconName } from "@workspace/mobile-ui"

/** A tile with its label underneath, for the two or three things a screen is usually opened for. */
export function RoundAction({
  icon,
  label,
  onPress,
  onMoney = false,
}: {
  icon: IconName
  label: string
  onPress: () => void
  onMoney?: boolean
}) {
  const ui = useUi()
  const color = onMoney ? ui.onMoney : ui.text
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({ flex: 1, alignItems: "center", gap: 8, opacity: pressed ? 0.8 : 1 })}
    >
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: radii.button,
          backgroundColor: onMoney ? "rgba(255, 255, 255, 0.16)" : ui.fill,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name={icon} size={22} color={color} />
      </View>
      <Text style={{ ...type.meta, fontWeight: "600", color, textAlign: "center" }}>{label}</Text>
    </Pressable>
  )
}
