import * as Sentry from "@sentry/react-native"
import Constants from "expo-constants"
import * as Device from "expo-device"
import * as Notifications from "expo-notifications"
import { Platform } from "react-native"

import { getOrCreateDeviceId } from "@/lib/auth/use-customer-session"
import { postJson } from "@/lib/api-client"
import {
  configureNotificationHandler,
  ensureAndroidChannel,
  isNotificationsSupported,
} from "@/lib/notifications-core"

function getEasProjectId(): string | undefined {
  return Constants.expoConfig?.extra?.eas?.projectId as string | undefined
}

/** Asked once per launch. Coming back from the phone's own dialog counts as returning to the app,
 * so asking on every return would ask again the moment someone says no. */
let asked = false

async function requestPushPermissions(prompt: boolean): Promise<boolean> {
  if (!isNotificationsSupported()) return false

  configureNotificationHandler()
  await ensureAndroidChannel()

  const { status: existing } = await Notifications.getPermissionsAsync()
  if (existing === "granted") {
    return true
  }
  if (!prompt || asked) return false
  asked = true

  const { status } = await Notifications.requestPermissionsAsync()
  return status === "granted"
}

export async function getCustomerExpoPushToken(): Promise<string | null> {
  // expo-constants' Constants.isDevice is deprecated and comes back
  // `undefined` (not `false`) on real hardware on this SDK — it silently
  // skipped every physical device. expo-device's Device.isDevice is the
  // maintained replacement.
  if (!isNotificationsSupported() || !Device.isDevice) {
    return null
  }

  const projectId = getEasProjectId()
  if (!projectId) {
    console.warn("[push] Missing EAS projectId in app config")
    Sentry.captureMessage("[push] Missing EAS projectId in app config", "warning")
    return null
  }

  try {
    const token = await Notifications.getExpoPushTokenAsync({ projectId })
    return token.data
  } catch (error) {
    console.warn("[push] getExpoPushTokenAsync failed:", error)
    Sentry.captureException(error, { tags: { flow: "push-token-generation" } })
    return null
  }
}

/** One at a time and in order: a slow signed-out call landing after a sign-in would unlink the phone. */
let queue: Promise<unknown> = Promise.resolve()

export function registerCustomerPushToken(...args: Parameters<typeof register>): Promise<void> {
  const run = queue.then(() => register(...args))
  queue = run.catch(() => {})
  return run
}

async function register(
  getToken: () => Promise<string | null>,
  /** `signedOut`: nobody is signed in, so the API stops sending this phone the last person's alerts. */
  { signedOut, prompt }: { signedOut: boolean; prompt: boolean },
): Promise<void> {
  if (!isNotificationsSupported()) return

  if (!(await requestPushPermissions(prompt))) return

  const expoPushToken = await getCustomerExpoPushToken()
  if (!expoPushToken) {
    return
  }

  const platform = Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : undefined
  const anonymousDeviceId = await getOrCreateDeviceId()
  const token = await getToken().catch(() => null)

  try {
    await postJson(
      "/v1/public/push-tokens",
      { expoPushToken, platform, anonymousDeviceId, ...(signedOut ? { signedOut } : {}) },
      token ? { Authorization: `Bearer ${token}` } : undefined,
      { retry: true },
    )
  } catch (error) {
    Sentry.captureException(error, { tags: { flow: "push-token-post" } })
    throw error
  }
}
