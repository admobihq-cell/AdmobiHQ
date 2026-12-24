import Feather from "@expo/vector-icons/Feather"
import type { ReactNode } from "react"
import { ActivityIndicator, Keyboard, Pressable, View, type StyleProp, type ViewStyle } from "react-native"

import { Text } from "./text"
import { useUi } from "./theme"
import { radii, toneColors, type, type Tone, lightUi } from "./tokens"

export type IconName = keyof typeof Feather.glyphMap

export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color?: string }) {
  const ui = useUi()
  return <Feather name={name} size={size} color={color ?? ui.text} />
}

const pressedStyle = (pressed: boolean, disabled?: boolean): ViewStyle => ({
  opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
})

export type ButtonKind = "primary" | "secondary" | "text" | "danger" | "onMoney" | "onMoneySoft"

export function Button({
  label,
  onPress,
  kind = "primary",
  icon,
  size = "large",
  loading = false,
  disabled = false,
  style,
  accessibilityHint,
}: {
  label: string
  onPress?: () => void
  kind?: ButtonKind
  icon?: IconName
  /** 56 for a screen's main action, 44 inside cards. */
  size?: "large" | "medium"
  loading?: boolean
  disabled?: boolean
  style?: StyleProp<ViewStyle>
  accessibilityHint?: string
}) {
  const ui = useUi()
  const { bg, fg } = {
    primary: { bg: ui.ink, fg: ui.onInk },
    secondary: { bg: ui.fill, fg: ui.text },
    text: { bg: "transparent", fg: ui.muted },
    // The light theme's red in both: dark mode's is too pale to carry white words.
    danger: { bg: lightUi.bad, fg: "#FFFFFF" },
    onMoney: { bg: "#FAF9F7", fg: "#1C1A17" },
    onMoneySoft: { bg: "rgba(28, 26, 23, 0.24)", fg: ui.onMoney },
  }[kind]
  const off = disabled || loading
  return (
    <Pressable
      onPress={() => {
        // An open keyboard would hide whatever the press brings up, such as why it failed.
        Keyboard.dismiss()
        onPress?.()
      }}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: off, busy: loading }}
      style={({ pressed }) => [
        {
          minHeight: size === "large" ? 56 : 44,
          paddingHorizontal: 16,
          paddingVertical: 8,
          borderRadius: radii.button,
          backgroundColor: bg,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
        },
        pressedStyle(pressed, off && !loading),
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} size={18} color={fg} /> : null}
      <Text style={{ ...type.row, fontSize: size === "large" ? 16 : 15, color: fg, textAlign: "center", flexShrink: 1 }}>
        {label}
      </Text>
    </Pressable>
  )
}

export function IconButton({
  icon,
  label,
  onPress,
  badge = 0,
  tone = "fill",
  size = 48,
  disabled = false,
}: {
  icon: IconName
  /** Read out by screen readers; the button shows only its icon. */
  label: string
  onPress?: () => void
  badge?: number
  tone?: "fill" | "onMoney" | "card" | "ink"
  size?: number
  disabled?: boolean
}) {
  const ui = useUi()
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityState={{ disabled }}
      accessibilityRole="button"
      accessibilityLabel={badge > 0 ? `${label}, ${badge} new` : label}
      hitSlop={size < 44 ? (44 - size) / 2 : undefined}
      style={({ pressed }) => [
        {
          width: size,
          height: size,
          borderRadius: radii.button,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: {
            fill: ui.fill,
            card: ui.card,
            ink: ui.ink,
            onMoney: "rgba(255, 255, 255, 0.16)",
          }[tone],
        },
        pressedStyle(pressed, disabled),
      ]}
    >
      <Icon name={icon} size={20} color={tone === "onMoney" ? ui.onMoney : tone === "ink" ? ui.onInk : ui.text} />
      {badge > 0 ? (
        <View
          style={{
            position: "absolute",
            top: 4,
            right: 2,
            minWidth: 20,
            height: 20,
            paddingHorizontal: 5,
            borderRadius: radii.pill,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: tone === "onMoney" ? "#FAF9F7" : ui.money,
          }}
        >
          <Text style={{ ...type.small, fontWeight: "700", color: tone === "onMoney" ? "#8A3B1F" : ui.onMoney }}>
            {badge > 9 ? "9+" : badge}
          </Text>
        </View>
      ) : null}
    </Pressable>
  )
}

export function Chip({
  label,
  selected = false,
  tone = "neutral",
  check = false,
  disabled = false,
  onPress,
}: {
  label: string
  selected?: boolean
  /** Tints an unselected chip, e.g. "Needs you". */
  tone?: Tone
  /** Shows a tick when selected, for lists where several can be on. */
  check?: boolean
  disabled?: boolean
  onPress?: () => void
}) {
  const ui = useUi()
  const soft = toneColors(ui, tone)
  const fg = selected ? ui.onInk : tone === "neutral" ? ui.text : soft.fg
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={check ? "checkbox" : "button"}
      accessibilityState={check ? { checked: selected, disabled } : { selected, disabled }}
      hitSlop={{ top: 2, bottom: 2 }}
      style={({ pressed }) => [
        {
          minHeight: 40,
          paddingHorizontal: 14,
          borderRadius: check ? radii.button : radii.tile,
          backgroundColor: selected ? ui.ink : soft.bg,
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
        },
        pressedStyle(pressed, disabled),
      ]}
    >
      {check && selected ? <Icon name="check" size={15} color={fg} /> : null}
      <Text style={{ ...type.label, color: fg }}>{label}</Text>
    </Pressable>
  )
}

export function Pill({ label, tone = "neutral" }: { label: string; tone?: Tone }) {
  const c = toneColors(useUi(), tone)
  return (
    <View
      style={{
        alignSelf: "flex-start",
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: radii.pill,
        backgroundColor: c.bg,
      }}
    >
      <Text style={{ ...type.meta, fontWeight: "600", color: c.fg }}>{label}</Text>
    </View>
  )
}

/** Square icon tile that opens a row. */
export function IconTile({ icon, tone = "neutral", children }: { icon?: IconName; tone?: Tone; children?: ReactNode }) {
  const ui = useUi()
  const c = toneColors(ui, tone)
  return (
    <View
      style={{
        width: 40,
        height: 40,
        borderRadius: radii.tile,
        backgroundColor: c.bg,
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      {children ?? (icon ? <Icon name={icon} size={18} color={tone === "neutral" ? ui.text : c.fg} /> : null)}
    </View>
  )
}
