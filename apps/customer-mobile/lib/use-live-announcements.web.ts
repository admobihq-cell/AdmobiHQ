import { useCallback, useEffect, useState } from "react"

import { DEMO_ANNOUNCEMENTS } from "@/lib/demo/mock-data"
import { announcementDeliveryToNotificationItem, type NotificationItem } from "@/lib/notifications-data"
import type { LiveAnnouncements } from "@/lib/use-live-announcements"

/**
 * Web build of useLiveAnnouncements — Metro resolves this over
 * use-live-announcements.ts when bundling for web. The web export only ever
 * serves the marketing-site app demo (see lib/support.web.ts), so this
 * returns static sample content instead of hitting a real backend.
 */
export function useLiveAnnouncements(): LiveAnnouncements {
  const [items, setItems] = useState<NotificationItem[]>([])
  const [loading, setLoading] = useState(true)

  const refetch = useCallback(async () => {
    setItems(DEMO_ANNOUNCEMENTS.map(announcementDeliveryToNotificationItem))
    setLoading(false)
  }, [])

  useEffect(() => {
    void refetch()
  }, [refetch])

  return {
    items,
    loading,
    failed: false,
    refetch,
    hasOlder: false,
    loadOlder: () => Promise.resolve(),
    loadingOlder: false,
    olderFailed: false,
  }
}
