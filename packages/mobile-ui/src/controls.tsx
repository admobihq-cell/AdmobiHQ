import Feather from "@expo/vector-icons/Feather"
import type { ReactNode } from "react"
import { ActivityIndicator, Keyboard, Pressable, View, type StyleProp, type ViewStyle } from "react-native"

import { sayServiceDown, useServiceState } from "./service-state"
import { Text } from "./text"
import { useUi, useUiContext } from "./theme"
import { radii, toneColors, type, type Tone, lightUi } from "./tokens"

export type IconName = keyof typeof Feather.glyphMap

export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color?: string }) {
  const ui = useUi()
  return <Feather name={name} size={size} color={color ?? ui.text} />
}

const pressedStyle = (pressed: boolean, disabled?: boolean): ViewStyle => ({
  opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
})

export type ButtonKind = "primary" | "secondary" | "text" | "danger" | "dangerSoft" | "onMoney" | "onMoneySoft"

export function Button({
  label,
  onPress,
  kind = "primary",
  icon,
  size = "large",
  loading = false,
  disabled = false,
  sends = false,
  style,
  accessibilityHint,
  accessibilityLabel = label,
}: {
  label: string
  onPress?: () => void
  kind?: ButtonKind
  icon?: IconName
  /** 56 for a screen's main action, 44 inside cards. The ops app: 44 and 36. */
  size?: "large" | "medium"
  loading?: boolean
  disabled?: boolean
  /** It sends something to our API: greyed while that is down, and a press says so. Never on anything about an SOS. */
  sends?: boolean
  style?: StyleProp<ViewStyle>
  accessibilityHint?: string
  /** When the words on the button don't say which item it is for. */
  accessibilityLabel?: string
}) {
  const { colors: ui, compact } = useUiContext()
  const height = (size === "large" ? 56 : 44) - (compact ? (size === "large" ? 12 : 8) : 0)
  const { bg, fg } = {
    primary: { bg: ui.ink, fg: ui.onInk },
    secondary: { bg: ui.fill, fg: ui.text },
    text: { bg: "transparent", fg: ui.muted },
    // The light theme's red in both: dark mode's is too pale to carry white words.
    danger: { bg: lightUi.bad, fg: "#FFFFFF" },
    dangerSoft: { bg: ui.badSoft, fg: ui.onBadSoft },
    onMoney: { bg: "#FAF9F7", fg: "#1C1A17" },
    onMoneySoft: { bg: "rgba(28, 26, 23, 0.24)", fg: ui.onMoney },
  }[kind]
  const off = disabled || loading
  const down = useServiceState() === "down" && sends
  return (
    <Pressable
      onPress={() => {
        // An open keyboard would hide whatever the press brings up, such as why it failed.
        Keyboard.dismiss()
        if (down) sayServiceDown()
        else onPress?.()
      }}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={down ? "Admobi is down right now" : accessibilityHint}
      accessibilityState={{ disabled: off, busy: loading }}
      hitSlop={height < 44 ? { top: 4, bottom: 4 } : undefined}
      style={({ pressed }) => [
        {
          minHeight: height,
          paddingHorizontal: compact && size === "medium" ? 14 : 16,
          paddingVertical: height < 44 ? 6 : 8,
          borderRadius: compact ? radii.compact : radii.button,
          backgroundColor: bg,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
        },
        pressedStyle(pressed, (off || down) && !loading),
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} size={18} color={fg} /> : null}
      <Text style={{ ...type.row, fontSize: (size === "large" ? 16 : 15) - (compact ? 1 : 0), color: fg, textAlign: "center", flexShrink: 1 }}>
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
  size: sizeProp,
  disabled = false,
  sends = false,
}: {
  icon: IconName
  /** Read out by screen readers; the button shows only its icon. */
  label: string
  onPress?: () => void
  badge?: number
  tone?: "fill" | "onMoney" | "card" | "ink"
  /** 48 unless given; 36 in the ops app. */
  size?: number
  disabled?: boolean
  /** As on `Button`. */
  sends?: boolean
}) {
  const { colors: ui, compact } = useUiContext()
  const size = sizeProp ?? (compact ? 36 : 48)
  const down = useServiceState() === "down" && sends
  return (
    <Pressable
      onPress={down ? sayServiceDown : onPress}
      accessibilityHint={down ? "Admobi is down right now" : undefined}
      disabled={disabled}
      accessibilityState={{ disabled }}
      accessibilityRole="button"
      accessibilityLabel={badge > 0 ? `${label}, ${badge} new` : label}
      hitSlop={size < 44 ? (44 - size) / 2 : undefined}
      style={({ pressed }) => [
        {
          width: size,
          height: size,
          borderRadius: compact ? radii.tile : radii.button,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: {
            fill: ui.fill,
            card: ui.card,
            ink: ui.ink,
            onMoney: "rgba(255, 255, 255, 0.16)",
          }[tone],
        },
        pressedStyle(pressed, disabled || down),
      ]}
    >
      <Icon name={icon} size={size < 40 ? 18 : 20} color={tone === "onMoney" ? ui.onMoney : tone === "ink" ? ui.onInk : ui.text} />
      {badge > 0 ? (
        <View
          style={{
            position: "absolute",
            top: compact ? -6 : 4,
            right: compact ? -6 : 2,
            minWidth: 20,
            height: 20,
            paddingHorizontal: 5,
            borderRadius: radii.pill,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: tone === "onMoney" ? "#FAF9F7" : compact ? lightUi.bad : ui.money,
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
  menu = false,
  disabled = false,
  onPress,
}: {
  label: string
  selected?: boolean
  /** Tints an unselected chip, e.g. "Needs you". */
  tone?: Tone
  /** Shows a tick when selected, for lists where several can be on. */
  check?: boolean
  /** It opens a list to choose from: shows the dropdown arrow. */
  menu?: boolean
  disabled?: boolean
  onPress?: () => void
}) {
  const { colors: ui, compact } = useUiContext()
  const soft = toneColors(ui, tone)
  const fg = selected ? ui.onInk : tone === "neutral" ? ui.text : soft.fg
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={check ? "checkbox" : "button"}
      accessibilityState={check ? { checked: selected, disabled } : { selected, disabled }}
      hitSlop={compact ? { top: 6, bottom: 6 } : { top: 2, bottom: 2 }}
      style={({ pressed }) => [
        {
          minHeight: compact ? 32 : 40,
          paddingHorizontal: compact ? 12 : 14,
          borderRadius: check ? radii.button : radii.tile,
          backgroundColor: selected ? ui.ink : compact && tone === "neutral" ? ui.card : soft.bg,
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          ...(compact ? { borderWidth: 1, borderColor: selected ? ui.ink : tone === "neutral" ? ui.border : soft.bg } : null),
        },
        pressedStyle(pressed, disabled),
      ]}
    >
      {check && selected ? <Icon name="check" size={15} color={fg} /> : null}
      <Text style={{ ...type.label, fontSize: compact ? 13 : 14, color: fg }}>{label}</Text>
      {menu ? <Icon name="chevron-down" size={14} color={fg} /> : null}
    </Pressable>
  )
}

/** One of a few, side by side: a date range, light or dark. Up to four short words. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  fill = false,
}: {
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
  /** Stretches to the width it's given instead of hugging its words. */
  fill?: boolean
}) {
  const ui = useUi()
  return (
    <View
      accessibilityRole="tablist"
      style={{ flexDirection: "row", alignSelf: fill ? "stretch" : "flex-start", padding: 3, borderRadius: radii.compact, backgroundColor: ui.fill }}
    >
      {options.map((option) => {
        const selected = option.value === value
        return (
          <Pressable
            key={option.value}
            onPress={() => selected || onChange(option.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            hitSlop={{ top: 8, bottom: 8 }}
            style={{
              flex: fill ? 1 : undefined,
              minHeight: 30,
              minWidth: 44,
              paddingHorizontal: 10,
              borderRadius: 7,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: selected ? ui.card : "transparent",
            }}
          >
            <Text style={{ ...type.label, fontSize: 13, color: selected ? ui.text : ui.muted }}>{option.label}</Text>
          </Pressable>
        )
      })}
    </View>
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
  const { colors: ui, compact } = useUiContext()
  const c = toneColors(ui, tone)
  return (
    <View
      style={{
        width: compact ? 36 : 40,
        height: compact ? 36 : 40,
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
