import { Image, Pressable, View } from "react-native"
import { Icon, Text, radii, type, useUi, type IconName } from "@workspace/mobile-ui"

import { formatRelativeTime, type NotificationCategory, type NotificationItem } from "@/lib/notifications-data"

const ICONS: Record<NotificationCategory, IconName> = {
  campaign: "activity",
  billing: "credit-card",
  announcement: "volume-2",
  promo: "gift",
  system: "info",
}

/** The dot on the right is its own button: filled is unread, and tapping it switches. */
export function NotificationRow({ item, onPress, onToggleRead }: { item: NotificationItem; onPress: () => void; onToggleRead: () => void }) {
  const ui = useUi()
  const when = formatRelativeTime(item.createdAt)
  return (
    <View>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${item.read ? "" : "New. "}${item.title}. ${item.body}. ${when}`}
        style={({ pressed }) => ({ padding: 14, paddingRight: 44, gap: 10, backgroundColor: pressed ? ui.hairline : undefined })}
      >
        <View style={{ flexDirection: "row", gap: 12 }}>
          <Icon name={ICONS[item.category]} size={20} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={type.row}>{item.title}</Text>
            <Text style={{ ...type.meta, color: ui.muted }}>{item.body}</Text>
          </View>
          <Text style={{ ...type.meta, color: ui.muted }}>{when}</Text>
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
