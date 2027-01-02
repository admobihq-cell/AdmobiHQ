import { useSSO } from "@clerk/expo"
import { useSignInWithGoogle } from "@clerk/expo/google"
import * as Sentry from "@sentry/react-native"
import Constants from "expo-constants"
import type { WebBrowserOpenOptions } from "expo-web-browser"
import { Platform } from "react-native"

import { useWarmUpBrowser } from "@/lib/auth/use-warm-up-browser"

/**
 * `signed-in`: the session is active and AuthGate takes over.
 * `cancelled`: they closed Google. A choice, not a failure.
 * `incomplete`: Google answered but Clerk still needs something, so there is no session.
 */
export type GoogleSignInResult = "signed-in" | "cancelled" | "incomplete"

/** In the app's own task, or Android covers the way back with the launch screen. Clerk passes it on, though its type leaves it out. */
const BROWSER: { showInRecents?: boolean } & WebBrowserOpenOptions = { createTask: false }

/** Set by app.config.js. Until the Google client IDs exist, sign-in uses the browser. */
function hasNativeGoogle(): boolean {
  const extra = Constants.expoConfig?.extra
  if (!extra?.EXPO_PUBLIC_CLERK_GOOGLE_WEB_CLIENT_ID) return false
  if (Platform.OS === "android") return true
  // Without the URL scheme in the build, Google's iOS SDK crashes instead of failing.
  return (
    Platform.OS === "ios" &&
    Boolean(extra.EXPO_PUBLIC_CLERK_GOOGLE_IOS_CLIENT_ID && extra.EXPO_PUBLIC_CLERK_GOOGLE_IOS_URL_SCHEME)
  )
}

/** Google's account picker over the app where it can be shown, the browser everywhere else. */
export function useGoogleSignIn(): () => Promise<GoogleSignInResult> {
  useWarmUpBrowser()
  const { startGoogleAuthenticationFlow } = useSignInWithGoogle()
  const { startSSOFlow } = useSSO()

  async function withPicker(): Promise<GoogleSignInResult> {
    const { createdSessionId, setActive, signUp } = await startGoogleAuthenticationFlow()
    if (createdSessionId && setActive) {
      await setActive({ session: createdSessionId })
      return "signed-in"
    }
    return signUp?.status === "missing_requirements" ? "incomplete" : "cancelled"
  }

  async function withBrowser(): Promise<GoogleSignInResult> {
    const { createdSessionId, setActive, authSessionResult } = await startSSOFlow({
      strategy: "oauth_google",
      authSessionOptions: BROWSER,
    })
    if (createdSessionId && setActive) {
      await setActive({ session: createdSessionId })
      return "signed-in"
    }
    return authSessionResult?.type === "success" ? "incomplete" : "cancelled"
  }

  return async () => {
    if (!hasNativeGoogle()) return withBrowser()
    try {
      return await withPicker()
    } catch (error) {
      // Clerk answered with a reason worth showing. Anything else is the phone (no Google Play
      // services, no account, a fingerprint Google doesn't know), and the browser still works there.
      if (error && typeof error === "object" && "errors" in error) throw error
      Sentry.captureException(error, { tags: { flow: "google-sign-in" } })
      return withBrowser()
    }
  }
}
