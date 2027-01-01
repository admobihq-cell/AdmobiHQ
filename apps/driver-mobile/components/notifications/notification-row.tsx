import { Image, Pressable, View } from "react-native"
import { Icon, Text, radii, type, useUi } from "@workspace/mobile-ui"

import { formatRelativeTime, type NotificationItem } from "@/lib/notifications-data"

/** The dot on the right is its own button: filled is unread, and tapping it switches. */
export function NotificationRow({ item, onPress, onToggleRead }: { item: NotificationItem; onPress: () => void; onToggleRead: () => void }) {
  const ui = useUi()
  const when = `${item.label} · ${formatRelativeTime(item.createdAt)}`
  return (
    <View>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${item.read ? "" : "New. "}${item.title}. ${item.body}. ${item.imageAlt ? `Picture: ${item.imageAlt}. ` : ""}${when}`}
        style={({ pressed }) => ({ padding: 14, paddingRight: 44, gap: 10, backgroundColor: pressed ? ui.hairline : undefined })}
      >
        <View style={{ flexDirection: "row", gap: 12 }}>
          <Icon name={item.icon} size={20} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={type.row}>{item.title}</Text>
            <Text style={{ ...type.meta, color: ui.muted }}>{item.body}</Text>
            <Text style={{ ...type.small, color: ui.muted }}>{when}</Text>
          </View>
        </View>
        {item.imageUrl ? (
          <Image
            source={{ uri: item.imageUrl }}
            style={{ marginRight: -30, aspectRatio: 2, borderRadius: radii.tile, backgroundColor: ui.fill }}
            resizeMode="cover"
            accessibilityIgnoresInvertColors
          />
        ) : null}
      </Pressable>
      <Pressable
        onPress={onToggleRead}
        accessibilityRole="button"
        accessibilityLabel={`Mark ${item.title} as ${item.read ? "unread" : "read"}`}
        style={({ pressed }) => ({ position: "absolute", top: 0, right: 0, width: 44, height: 48, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.5 : 1 })}
      >
        <View
          style={{ width: 10, height: 10, borderRadius: 5, borderWidth: 1.5, borderColor: item.read ? ui.faint : ui.bad, backgroundColor: item.read ? undefined : ui.bad }}
        />
      </Pressable>
    </View>
  )
}
