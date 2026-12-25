import { useAuth } from "@clerk/clerk-expo"
import { useEffect } from "react"
import { AppState, type AppStateStatus } from "react-native"

import { useOpenHref } from "@/lib/open-href"
import { useOpsClient } from "@/lib/ops-client"
import {
  addPushResponseListener,
  getColdStartPushDeepLink,
  isPushSupported,
  registerOpsPushToken,
  unregisterOpsPushToken,
} from "@/lib/push-notifications"

/**
 * Registers Expo push token with the API when ops staff are signed in.
 * Safe to ship via EAS Update — native expo-notifications is already in the APK.
 */
export function useOpsPushNotifications(enabled: boolean) {
  const client = useOpsClient()
  const { isSignedIn } = useAuth()
  const open = useOpenHref()
  const pushSupported = isPushSupported()

  useEffect(() => {
    if (!pushSupported || !enabled || !isSignedIn) return

    void registerOpsPushToken(client).catch((error) => {
      console.warn("[push] register failed:", error)
    })

    const onAppState = (state: AppStateStatus) => {
      if (state !== "active") return
      void registerOpsPushToken(client).catch(() => {})
    }

    const sub = AppState.addEventListener("change", onAppState)
    return () => sub.remove()
  }, [pushSupported, enabled, isSignedIn, client])

  useEffect(() => {
    if (!pushSupported || !enabled) return

    void getColdStartPushDeepLink().then((link) => {
      if (link) {
        open(link.href)
      }
    })

    return addPushResponseListener((link) => {
      open(link.href)
    })
  }, [pushSupported, enabled, open])

}

/** Signs out, taking this phone off staff alerts first: the API only accepts that from someone signed in. */
export function useSignOut(): () => Promise<void> {
  const client = useOpsClient()
  const { signOut } = useAuth()
  return async () => {
    // Without a connection this must not hold up signing out.
    await Promise.race([unregisterOpsPushToken(client), new Promise((resolve) => setTimeout(resolve, 4_000))])
    await signOut()
  }
}
