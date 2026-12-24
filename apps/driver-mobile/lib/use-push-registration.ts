import { useEffect } from "react"
import { AppState, type AppStateStatus } from "react-native"
import { useAuth } from "@clerk/expo"
import { useQueryClient } from "@tanstack/react-query"
import { useRouter, type Href } from "expo-router"

import { LIVE_KEYS } from "@/components/live-updates"
import {
  addPushReceivedListener,
  addPushResponseListener,
  getColdStartPushDeepLink,
  isNotificationsSupported,
} from "@/lib/notifications-core"
import { registerDriverPushToken } from "@/lib/push-registration"

/**
 * Registers this phone for push under the signed-in account, opens the screen a tapped
 * notification names, and refreshes what an arriving one is about.
 */
export function usePushRegistration() {
  const pushSupported = isNotificationsSupported()
  const { getToken, userId } = useAuth()
  const router = useRouter()
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!pushSupported) return

    void registerDriverPushToken(getToken).catch((error) => {
      console.warn("[push] register failed:", error)
    })

    const onAppState = (state: AppStateStatus) => {
      if (state !== "active") return
      void registerDriverPushToken(getToken).catch(() => {})
    }

    const sub = AppState.addEventListener("change", onAppState)
    return () => sub.remove()
    // userId on purpose: getToken keeps its identity across sign-in, and a token registered before
    // it would stay unlinked to the account until the app next came to the front.
  }, [pushSupported, getToken, userId])

  useEffect(() => {
    if (!pushSupported) return

    void getColdStartPushDeepLink().then((link) => {
      if (link) router.push(link.href as Href)
    })
    return addPushResponseListener((link) => router.push(link.href as Href))
  }, [pushSupported, router])

  useEffect(() => {
    if (!pushSupported) return
    return addPushReceivedListener(() => {
      for (const queryKey of LIVE_KEYS) void queryClient.invalidateQueries({ queryKey })
    })
  }, [pushSupported, queryClient])
}
