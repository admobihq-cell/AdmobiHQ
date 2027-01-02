import { useCallback, useMemo } from "react"
import { Platform } from "react-native"
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query"
import { mergeFeeds } from "@workspace/ops-contracts/inbox-feed"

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
 * React Native. Each pages on its own; `mergeFeeds` keeps the one list in date order.
 */
export function useCustomerInbox() {
  const getToken = useTokenGetter()
  const queryClient = useQueryClient()
  const announcements = useLiveAnnouncements()

  const campaigns = useInfiniteQuery({
    queryKey: CAMPAIGN_NOTIFICATIONS_KEY,
    queryFn: ({ pageParam }) => fetchCustomerNotifications(getToken, pageParam),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.next_cursor,
    enabled: CAMPAIGN_FEED_ENABLED,
  })
  const { data: campaignData, refetch: refetchCampaigns } = campaigns
  const { items: news, hasOlder: moreNews, refetch: refetchNews } = announcements

  const items = useMemo<NotificationItem[]>(
    () =>
      mergeFeeds([
        { items: news, hasMore: moreNews },
        {
          items: (campaignData?.pages.flatMap((page) => page.items) ?? []).map(customerNotificationToNotificationItem),
          hasMore: campaigns.hasNextPage,
        },
      ]),
    [news, moreNews, campaignData, campaigns.hasNextPage],
  )

  const refetch = useCallback(
    () => Promise.all([refetchNews(), CAMPAIGN_FEED_ENABLED ? refetchCampaigns() : null]),
    [refetchNews, refetchCampaigns],
  )
  const loadOlder = () =>
    Promise.all([moreNews ? announcements.loadOlder() : null, campaigns.hasNextPage ? campaigns.fetchNextPage() : null])
  const olderFailed = announcements.olderFailed || campaigns.isFetchNextPageError

  const setRead = useCallback(
    async (item: NotificationItem, read: boolean) => {
      if (item.read === read) return
      if (item.source === "campaign") {
        await setCustomerNotificationRead(getToken, item.sourceId, read).catch(() => {})
        await queryClient.invalidateQueries({ queryKey: CAMPAIGN_NOTIFICATIONS_KEY })
        return
      }
      await setCustomerAnnouncementRead(getToken, item.sourceId, read).catch(() => {})
      await refetchNews()
    },
    [refetchNews, getToken, queryClient],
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
    // The account feed counts all its unread on the server; announcements only what's loaded.
    unreadCount: news.filter((item) => !item.read).length + (campaignData?.pages[0]?.unread_count ?? 0),
    loading: announcements.loading || (CAMPAIGN_FEED_ENABLED && campaigns.isPending),
    /** Either feed didn't load, so an empty or short list isn't the whole story. */
    failed: (announcements.failed || campaigns.isError) && !olderFailed,
    refetch,
    hasOlder: moreNews || campaigns.hasNextPage,
    loadOlder,
    loadingOlder: announcements.loadingOlder || campaigns.isFetchingNextPage,
    olderFailed,
    setRead,
    markAllRead,
  }
}
