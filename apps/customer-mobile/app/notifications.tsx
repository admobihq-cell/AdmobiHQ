import { useRouter, type Href } from "expo-router"
import { useEffect, useState } from "react"
import { Pressable, View } from "react-native"
import {
  Button,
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
  SelectChip,
} from "@workspace/mobile-ui"

import { NotificationRow } from "@/components/notifications/notification-row"
import type { NotificationItem } from "@/lib/notifications-data"
import { useCustomerInbox } from "@/lib/use-customer-inbox"

export default function NotificationsScreen() {
  const ui = useUi()
  const router = useRouter()
  const { items, unreadCount, loading, failed, refetch, hasOlder, loadOlder, loadingOlder, olderFailed, setRead, markAllRead } =
    useCustomerInbox()
  /** "all", "unread", or a notification's label. */
  const [filter, setFilter] = useState("all")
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

  const labels = [...new Set(items.map((i) => i.label))].sort()
  // The chosen kind can vanish on a refresh; fall back to everything.
  const active = filter === "unread" || labels.includes(filter) ? filter : "all"
  const shown = items.filter((i) => active === "all" || (active === "unread" ? !i.read : i.label === active))

  const groups = [
    { title: "New", items: shown.filter((i) => !i.read) },
    { title: "Earlier", items: shown.filter((i) => i.read) },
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
      {items.length > 0 ? (
        <View style={{ flexDirection: "row" }}>
          <SelectChip
            title="Show"
            showTitle
            usual="all"
            options={[{ value: "all", label: "All" }, { value: "unread", label: "Unread" }, ...labels.map((l) => ({ value: l, label: l }))]}
            value={active}
            onChange={setFilter}
          />
        </View>
      ) : null}
      {loading && items.length === 0 ? (
        <Card flush>
          <SkeletonNotifications />
        </Card>
      ) : groups.length === 0 && !failed ? (
        <Card>
          {active === "all" ? (
            <EmptyState icon="bell" title="You're all caught up" detail="Campaign decisions, payments and news show up here." />
          ) : (
            <EmptyState
              icon="bell"
              title={active === "unread" ? "Nothing unread" : "Nothing here"}
              detail={hasOlder ? "Show older notifications to look further back." : "Choose All to see everything."}
              action={{ label: "Show all", onPress: () => setFilter("all") }}
            />
          )}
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
      {olderFailed ? (
        <LoadError message="We couldn't load older notifications. Check your connection and try again." onRetry={() => void loadOlder()} />
      ) : hasOlder ? (
        <Button kind="secondary" size="medium" label="Show older notifications" loading={loadingOlder} onPress={() => void loadOlder()} />
      ) : null}
    </Screen>
  )
}
