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
  const { getToken, userId, isLoaded } = useAuth()
  const router = useRouter()
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!pushSupported || !isLoaded) return
    // Tells the API to stop sending this phone the last person's alerts.
    const signedOut = !userId

    // Asked once they are in: before that there is nothing to be told about, and a "no" is hard to undo.
    void registerDriverPushToken(getToken, { signedOut, prompt: !signedOut }).catch((error) => {
      console.warn("[push] register failed:", error)
    })

    const onAppState = (state: AppStateStatus) => {
      if (state !== "active") return
      void registerDriverPushToken(getToken, { signedOut, prompt: false }).catch(() => {})
    }

    const sub = AppState.addEventListener("change", onAppState)
    return () => sub.remove()
    // userId on purpose: getToken keeps its identity across sign-in, and a token registered before
    // it would stay unlinked to the account until the app next came to the front.
  }, [pushSupported, getToken, userId, isLoaded])

  useEffect(() => {
    // Until Clerk has loaded there is no navigator to push onto.
    if (!pushSupported || !isLoaded) return

    void getColdStartPushDeepLink().then((link) => {
      if (link) router.push(link.href as Href)
    })
    return addPushResponseListener((link) => router.push(link.href as Href))
  }, [pushSupported, isLoaded, router])

  useEffect(() => {
    if (!pushSupported) return
    return addPushReceivedListener(() => {
      for (const queryKey of LIVE_KEYS) void queryClient.invalidateQueries({ queryKey })
    })
  }, [pushSupported, queryClient])
}
