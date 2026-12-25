import { useCallback, useMemo } from "react"
import { Platform } from "react-native"
import { useQuery, useQueryClient } from "@tanstack/react-query"

import { markCustomerAnnouncementsRead, setCustomerAnnouncementRead } from "@/lib/announcements-client"
import { DESIGN_PREVIEW } from "@/lib/env"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import {
  fetchCustomerNotifications,
  markCustomerNotificationsRead,
  setCustomerNotificationRead,
} from "@/lib/customer-notifications-client"
import {
  customerNotificationToNotificationItem,
  type NotificationItem,
} from "@/lib/notifications-data"
import { useLiveAnnouncements } from "@/lib/use-live-announcements"

export const CAMPAIGN_NOTIFICATIONS_KEY = ["customer-notifications"] as const

/** The web bundle only ever serves the marketing site's app demo, which has no
 * signed-in advertiser to fetch notifications for. */
const CAMPAIGN_FEED_ENABLED = Platform.OS !== "web" || DESIGN_PREVIEW

/**
 * The bell and the notifications screen read from here.
 *
 * Two sources merged on the device — ops announcements and campaign lifecycle
 * events — because they live in different tables with different lifetimes.
 * customer-web and both driver apps do exactly this; this is that pattern in
 * React Native.
 */
export function useCustomerInbox() {
  const getToken = useTokenGetter()
  const queryClient = useQueryClient()
  const announcements = useLiveAnnouncements()

  const campaignsQuery = useQuery({
    queryKey: CAMPAIGN_NOTIFICATIONS_KEY,
    queryFn: async () => {
      const items = await fetchCustomerNotifications(getToken)
      return items.map(customerNotificationToNotificationItem)
    },
    enabled: CAMPAIGN_FEED_ENABLED,
  })

  const items = useMemo<NotificationItem[]>(
    () =>
      [...announcements.items, ...(campaignsQuery.data ?? [])].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      ),
    [announcements.items, campaignsQuery.data],
  )

  const refetch = useCallback(async () => {
    await Promise.all([
      announcements.refetch(),
      CAMPAIGN_FEED_ENABLED ? campaignsQuery.refetch() : Promise.resolve(),
    ])
  }, [announcements, campaignsQuery])

  const setRead = useCallback(
    async (item: NotificationItem, read: boolean) => {
      if (item.read === read) return
      if (item.source === "campaign") {
        await setCustomerNotificationRead(getToken, item.sourceId, read).catch(() => {})
        await queryClient.invalidateQueries({ queryKey: CAMPAIGN_NOTIFICATIONS_KEY })
        return
      }
      await setCustomerAnnouncementRead(getToken, item.sourceId, read).catch(() => {})
      await announcements.refetch()
    },
    [announcements, getToken, queryClient],
  )

  const markAllRead = useCallback(async () => {
    await Promise.all([
      markCustomerAnnouncementsRead(getToken).catch(() => {}),
      CAMPAIGN_FEED_ENABLED
        ? markCustomerNotificationsRead(getToken).catch(() => {})
        : Promise.resolve(),
    ])
    await refetch()
  }, [getToken, refetch])

  return {
    items,
    unreadCount: items.filter((item) => !item.read).length,
    loading: announcements.loading || (CAMPAIGN_FEED_ENABLED && campaignsQuery.isPending),
    /** Either feed didn't load, so an empty or short list isn't the whole story. */
    failed: announcements.failed || campaignsQuery.isError,
    refetch,
    setRead,
    markAllRead,
  }
}
