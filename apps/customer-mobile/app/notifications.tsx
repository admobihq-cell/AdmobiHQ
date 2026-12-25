import { useRouter, type Href } from "expo-router"
import { useEffect, useState } from "react"
import { Pressable, View } from "react-native"
import {
  Card,
  Divided,
  EmptyState,
  LoadError,
  Screen,
  SkeletonNotifications,
  StackHeader,
  Text,
  type,
  useUi,
} from "@workspace/mobile-ui"

import { NotificationRow } from "@/components/notifications/notification-row"
import type { NotificationItem } from "@/lib/notifications-data"
import { useCustomerInbox } from "@/lib/use-customer-inbox"

export default function NotificationsScreen() {
  const ui = useUi()
  const router = useRouter()
  const { items, unreadCount, loading, failed, refetch, setRead, markAllRead } = useCustomerInbox()
  const [refreshing, setRefreshing] = useState(false)
  // Keeps "5m ago" true while the screen is open.
  const [, setClock] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setClock((n) => n + 1), 60_000)
    return () => clearInterval(id)
  }, [])

  function open(item: NotificationItem) {
    void setRead(item, true)
    if (item.href) router.push(item.href as Href)
  }

  const groups = [
    { title: "New", items: items.filter((i) => !i.read) },
    { title: "Earlier", items: items.filter((i) => i.read) },
  ].filter((g) => g.items.length > 0)

  return (
    <Screen
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true)
        void refetch().finally(() => setRefreshing(false))
      }}
      header={
        <StackHeader title="Notifications" onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}>
          {unreadCount > 0 ? (
            <Pressable onPress={() => void markAllRead()} accessibilityRole="button" hitSlop={14}>
              <Text style={{ ...type.label, textDecorationLine: "underline" }}>Mark all read</Text>
            </Pressable>
          ) : null}
        </StackHeader>
      }
    >
      {failed ? <LoadError message="We couldn't load all your notifications." onRetry={() => void refetch()} /> : null}
      {loading && items.length === 0 ? (
        <Card flush>
          <SkeletonNotifications />
        </Card>
      ) : groups.length === 0 && !failed ? (
        <Card>
          <EmptyState icon="bell" title="You're all caught up" detail="Campaign decisions, payments and news show up here." />
        </Card>
      ) : (
        groups.map((group) => (
          <View key={group.title} style={{ gap: 8 }}>
            <Text style={{ ...type.label, color: ui.muted }} accessibilityRole="header">
              {group.title}
            </Text>
            <Card flush>
              <Divided inset={46}>
                {group.items.map((item) => (
                  <NotificationRow key={item.id} item={item} onPress={() => open(item)} onToggleRead={() => void setRead(item, !item.read)} />
                ))}
              </Divided>
            </Card>
          </View>
        ))
      )}
    </Screen>
  )
}
