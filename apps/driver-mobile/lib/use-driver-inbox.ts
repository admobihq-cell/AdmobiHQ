import { useCallback, useMemo } from "react"
import { useAuth } from "@clerk/expo"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import type { DriverNotificationDto } from "@workspace/ops-contracts"

import { fetchDriverAnnouncements, markDriverAnnouncementsRead, setDriverAnnouncementRead } from "@/lib/announcements-client"
import { getJson, patchJson } from "@/lib/api-client"
import { DESIGN_PREVIEW } from "@/lib/design-preview"
import { accountNotificationToItem, announcementToItem, type NotificationItem } from "@/lib/notifications-data"

/**
 * The bell and the Updates screen read from here: broadcast announcements and the account's own
 * updates (application, payouts, SOS), which the API keeps apart. driver-web merges the same two.
 */
export function useDriverInbox() {
  const { getToken } = useAuth()
  const queryClient = useQueryClient()

  const announcements = useQuery({
    queryKey: ["live-announcements"],
    queryFn: () => fetchDriverAnnouncements(getToken),
  })
  const account = useQuery({
    queryKey: ["driver-notifications"],
    queryFn: async (): Promise<DriverNotificationDto[]> => {
      if (DESIGN_PREVIEW) return []
      const token = await getToken()
      const page = await getJson<{ items: DriverNotificationDto[] }>(
        "/v1/driver/notifications?limit=50",
        token ? { Authorization: `Bearer ${token}` } : {},
      )
      return page.items
    },
  })

  const items = useMemo<NotificationItem[]>(
    () =>
      [...(announcements.data ?? []).map(announcementToItem), ...(account.data ?? []).map(accountNotificationToItem)].sort(
        (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
      ),
    [announcements.data, account.data],
  )

  const { refetch: refetchAnnouncements } = announcements
  const { refetch: refetchAccount } = account
  const refetch = useCallback(
    () => Promise.all([refetchAnnouncements(), refetchAccount()]),
    [refetchAnnouncements, refetchAccount],
  )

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

  return {
    items,
    unreadCount: items.filter((i) => !i.read).length,
    loading: announcements.isPending || account.isPending,
    /** Either feed didn't load, so a short list isn't the whole story. */
    failed: announcements.isError || account.isError,
    refetch,
    setRead,
    markAllRead,
  }
}
