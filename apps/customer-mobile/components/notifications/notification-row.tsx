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

export function NotificationRow({ item, onPress }: { item: NotificationItem; onPress: () => void }) {
  const ui = useUi()
  const when = formatRelativeTime(item.createdAt)
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${item.read ? "" : "New. "}${item.title}. ${item.body}. ${when}`}
      style={({ pressed }) => ({ padding: 14, gap: 10, backgroundColor: pressed ? ui.hairline : undefined })}
    >
      <View style={{ flexDirection: "row", gap: 12 }}>
        <Icon name={ICONS[item.category]} size={20} />
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={type.row}>{item.title}</Text>
          <Text style={{ ...type.meta, color: ui.muted }}>{item.body}</Text>
        </View>
        <View style={{ alignItems: "flex-end", gap: 8 }}>
          <Text style={{ ...type.meta, color: ui.muted }}>{when}</Text>
          {item.read ? null : <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: ui.bad }} />}
        </View>
      </View>
      {item.imageUrl ? (
        <Image
          source={{ uri: item.imageUrl }}
          style={{ width: "100%", aspectRatio: 2, borderRadius: radii.tile, backgroundColor: ui.fill }}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
        />
      ) : null}
    </Pressable>
  )
}
