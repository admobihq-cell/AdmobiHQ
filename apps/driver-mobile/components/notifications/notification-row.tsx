import { Image, Pressable, View } from "react-native"
import { Icon, Text, radii, type, useUi } from "@workspace/mobile-ui"

import { formatRelativeTime, type NotificationItem } from "@/lib/notifications-data"

export function NotificationRow({ item, onPress }: { item: NotificationItem; onPress: () => void }) {
  const ui = useUi()
  const when = `${item.label} · ${formatRelativeTime(item.createdAt)}`
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${item.read ? "" : "New. "}${item.title}. ${item.body}. ${when}`}
      style={({ pressed }) => ({ padding: 14, gap: 10, backgroundColor: pressed ? ui.hairline : undefined })}
    >
      <View style={{ flexDirection: "row", gap: 12 }}>
        <Icon name={item.icon} size={20} />
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={type.row}>{item.title}</Text>
          <Text style={{ ...type.meta, color: ui.muted }}>{item.body}</Text>
          <Text style={{ ...type.small, color: ui.muted }}>{when}</Text>
        </View>
        {item.read ? null : <View style={{ width: 8, height: 8, marginTop: 7, borderRadius: 4, backgroundColor: ui.bad }} />}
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
