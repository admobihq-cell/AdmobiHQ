import { useMemo } from "react"
import { useInfiniteQuery } from "@tanstack/react-query"
import { useAuth } from "@clerk/expo"
import { nextAnnouncementCursor } from "@workspace/ops-contracts/inbox-feed"

import { fetchCustomerAnnouncements } from "@/lib/announcements-client"
import { announcementDeliveryToNotificationItem, type NotificationItem } from "@/lib/notifications-data"

export type LiveAnnouncements = {
  items: NotificationItem[]
  loading: boolean
  failed: boolean
  refetch: () => Promise<unknown>
  hasOlder: boolean
  loadOlder: () => Promise<unknown>
  loadingOlder: boolean
  olderFailed: boolean
}

/** Fetches this account's own delivered announcements — only what was sent
 * while this account was a resolved recipient, never the full app-wide feed. */
export function useLiveAnnouncements(): LiveAnnouncements {
  const { getToken } = useAuth()
  const query = useInfiniteQuery({
    queryKey: ["live-announcements"],
    queryFn: ({ pageParam }) => fetchCustomerAnnouncements(getToken, pageParam),
    initialPageParam: null as number | null,
    getNextPageParam: (_last, pages) => nextAnnouncementCursor(pages),
  })
  const items = useMemo(() => (query.data?.pages.flat() ?? []).map(announcementDeliveryToNotificationItem), [query.data])

  return {
    items,
    loading: query.isPending,
    failed: query.isError,
    refetch: query.refetch,
    hasOlder: query.hasNextPage,
    loadOlder: query.fetchNextPage,
    loadingOlder: query.isFetchingNextPage,
    olderFailed: query.isFetchNextPageError,
  }
}
