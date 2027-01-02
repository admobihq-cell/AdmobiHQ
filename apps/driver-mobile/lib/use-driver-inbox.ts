import { useCallback, useMemo } from "react"
import { useAuth } from "@clerk/expo"
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query"
import type { DriverNotificationDto } from "@workspace/ops-contracts"
import { mergeFeeds, nextAnnouncementCursor } from "@workspace/ops-contracts/inbox-feed"

import { fetchDriverAnnouncements, markDriverAnnouncementsRead, setDriverAnnouncementRead } from "@/lib/announcements-client"
import { getJson, patchJson } from "@/lib/api-client"
import { DESIGN_PREVIEW } from "@/lib/design-preview"
import { accountNotificationToItem, announcementToItem, type NotificationItem } from "@/lib/notifications-data"

type AccountPage = { items: DriverNotificationDto[]; next_cursor: number | null; unread_count: number }

/**
 * The bell and the Updates screen read from here: broadcast announcements and the account's own
 * updates (application, payouts, SOS), which the API keeps apart. driver-web merges the same two.
 * Each pages on its own; `mergeFeeds` keeps the one list in date order.
 */
export function useDriverInbox() {
  const { getToken } = useAuth()
  const queryClient = useQueryClient()

  const announcements = useInfiniteQuery({
    queryKey: ["live-announcements"],
    queryFn: ({ pageParam }) => fetchDriverAnnouncements(getToken, pageParam),
    initialPageParam: null as number | null,
    getNextPageParam: (_last, pages) => nextAnnouncementCursor(pages),
  })
  const account = useInfiniteQuery({
    queryKey: ["driver-notifications"],
    queryFn: async ({ pageParam }): Promise<AccountPage> => {
      if (DESIGN_PREVIEW) return { items: [], next_cursor: null, unread_count: 0 }
      const token = await getToken()
      return getJson<AccountPage>(
        `/v1/driver/notifications?limit=50${pageParam ? `&cursor=${pageParam}` : ""}`,
        token ? { Authorization: `Bearer ${token}` } : {},
      )
    },
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.next_cursor,
  })

  const news = useMemo(() => (announcements.data?.pages.flat() ?? []).map(announcementToItem), [announcements.data])
  const updates = useMemo(
    () => (account.data?.pages.flatMap((page) => page.items) ?? []).map(accountNotificationToItem),
    [account.data],
  )
  const items = useMemo<NotificationItem[]>(
    () =>
      mergeFeeds([
        { items: news, hasMore: announcements.hasNextPage },
        { items: updates, hasMore: account.hasNextPage },
      ]),
    [news, updates, announcements.hasNextPage, account.hasNextPage],
  )

  const { refetch: refetchAnnouncements } = announcements
  const { refetch: refetchAccount } = account
  const refetch = useCallback(
    () => Promise.all([refetchAnnouncements(), refetchAccount()]),
    [refetchAnnouncements, refetchAccount],
  )
  const loadOlder = () =>
    Promise.all([
      announcements.hasNextPage ? announcements.fetchNextPage() : null,
      account.hasNextPage ? account.fetchNextPage() : null,
    ])

  const markAccount = useCallback(
    async (path: string, body: object) => {
      const token = await getToken()
      await patchJson(path, body, token ? { Authorization: `Bearer ${token}` } : {}).catch(() => {})
      await queryClient.invalidateQueries({ queryKey: ["driver-notifications"] })
    },
    [getToken, queryClient],
  )
  const markAnnouncements = useCallback(async () => {
    await markDriverAnnouncementsRead(getToken).catch(() => {})
    await refetchAnnouncements()
  }, [getToken, refetchAnnouncements])

  const setRead = async (item: NotificationItem, read: boolean) => {
    if (item.read === read) return
    if (item.source === "announcement") {
      await setDriverAnnouncementRead(getToken, item.sourceId, read).catch(() => {})
      await refetchAnnouncements()
    } else await markAccount(`/v1/driver/notifications/${item.sourceId}`, { read })
  }
  const markAllRead = () => Promise.all([markAnnouncements(), markAccount("/v1/driver/notifications/read", {})])

  const olderFailed = announcements.isFetchNextPageError || account.isFetchNextPageError

  return {
    items,
    /** Every announcement loaded, including any the merged list is still holding back. */
    news,
    // The account feed counts all its unread on the server; announcements only what's loaded.
    unreadCount: news.filter((i) => !i.read).length + (account.data?.pages[0]?.unread_count ?? 0),
    loading: announcements.isPending || account.isPending,
    /** Either feed didn't load, so a short list isn't the whole story. */
    failed: (announcements.isError || account.isError) && !olderFailed,
    refetch,
    hasOlder: announcements.hasNextPage || account.hasNextPage,
    loadOlder,
    loadingOlder: announcements.isFetchingNextPage || account.isFetchingNextPage,
    olderFailed,
    setRead,
    markAllRead,
  }
}
