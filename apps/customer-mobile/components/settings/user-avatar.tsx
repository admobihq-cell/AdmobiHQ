import { Image, View } from "react-native"
import { Icon, Text, useUi } from "@workspace/mobile-ui"

export function initialsOf(name?: string | null): string {
  return (name ?? "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")
}

/** People are circles; `solid` marks you. Decorative, since the name is always next to it. */
export function UserAvatar({
  imageUrl,
  name,
  size = 40,
  solid = false,
}: {
  imageUrl?: string | null
  name?: string | null
  size?: number
  solid?: boolean
}) {
  const ui = useUi()
  const fg = solid ? ui.onInk : ui.text
  const initials = initialsOf(name)
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: solid ? ui.ink : ui.fill,
      }}
    >
      {imageUrl ? (
        <Image source={{ uri: imageUrl }} style={{ width: size, height: size }} accessibilityIgnoresInvertColors />
      ) : initials ? (
        <Text style={{ fontSize: size * 0.34, fontWeight: "700", color: fg }}>{initials}</Text>
      ) : (
        <Icon name="user" size={size * 0.5} color={fg} />
      )}
    </View>
  )
}
