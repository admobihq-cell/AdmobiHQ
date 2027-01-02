import { useAuth } from "@clerk/expo"
import { useRouter, useSegments } from "expo-router"
import { useEffect, useState } from "react"
import { StyleSheet, View } from "react-native"
import Animated, { FadeOut } from "react-native-reanimated"
import { ServiceBanner } from "@workspace/mobile-ui"

import { AccountGate } from "@/components/account-gate"
import { BrandedSplashScreen } from "@/components/BrandedSplashScreen"
import { SKIP_SIGN_IN } from "@/lib/design-preview"
import { API_URL } from "@/lib/driver-profile"
import { claimQueryCache, reloadFailed } from "@/lib/query-client"
import { useThemeColors } from "@/lib/theme"

const AUTH_SCREENS = ["sign-in", "sign-up"]
/** Readable before signing in. */
const PUBLIC_SCREENS = ["legal"]

export function AuthGate({ children }: { children: React.ReactNode }) {
  const { isLoaded, isSignedIn, userId } = useAuth()
  const segments = useSegments()
  const router = useRouter()
  const colors = useThemeColors()
  const [opened, setOpened] = useState(false)

  const inAuthScreen = AUTH_SCREENS.includes(segments[0] ?? "")
  const needsSignIn = !inAuthScreen && !PUBLIC_SCREENS.includes(segments[0] ?? "")

  useEffect(() => {
    if (isLoaded) claimQueryCache(userId ?? null)
  }, [isLoaded, userId])

  useEffect(() => {
    if (!isLoaded || SKIP_SIGN_IN) return

    if (!isSignedIn && needsSignIn) {
      router.replace("/sign-in")
      return
    }

    if (isSignedIn && inAuthScreen) {
      router.replace("/(tabs)")
    }
  }, [isLoaded, isSignedIn, inAuthScreen, needsSignIn, router])

  if (SKIP_SIGN_IN) {
    return (
      <ServiceBanner apiUrl={API_URL} shown onBack={reloadFailed}>
        {children}
      </ServiceBanner>
    )
  }

  // Once a screen has been shown the navigator stays mounted. Clerk reports "not loaded" for a moment whenever the
  // session changes, and unmounting for that is what flashed the splash and a second sign-in screen mid sign-in.
  const inPlace = isLoaded && (isSignedIn ? !inAuthScreen : !needsSignIn)
  if (inPlace && !opened) setOpened(true)

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {opened ? (
        <ServiceBanner apiUrl={API_URL} shown={Boolean(isSignedIn)} onBack={reloadFailed}>
          <AccountGate>{children}</AccountGate>
        </ServiceBanner>
      ) : null}
      {/* Fades off the first screen, which is already drawn under it. */}
      {opened ? null : (
        <Animated.View exiting={FadeOut.duration(240)} style={StyleSheet.absoluteFill}>
          <BrandedSplashScreen />
        </Animated.View>
      )}
    </View>
  )
}
