import { ClerkProvider, useAuth } from "@clerk/expo"
import { tokenCache } from "@clerk/expo/token-cache"
import * as Sentry from "@sentry/react-native"
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client"
import { Stack, useRouter } from "expo-router"
import * as SplashScreen from "expo-splash-screen"
import { StatusBar } from "expo-status-bar"
import * as WebBrowser from "expo-web-browser"
import { useEffect, useState } from "react"
import { InteractionManager, StyleSheet, useColorScheme, View } from "react-native"
import { StackHeader, Text } from "@workspace/mobile-ui"
import { KeyboardProvider } from "react-native-keyboard-controller"
import Animated, { FadeOut } from "react-native-reanimated"
import { SafeAreaProvider } from "react-native-safe-area-context"
import { enableFreeze } from "react-native-screens"

import { AppErrorBoundary } from "@/components/AppErrorBoundary"
import { AppTour } from "@/components/app-tour"
import { AuthGate } from "@/components/AuthGate"
import { BrandedSplashScreen } from "@/components/BrandedSplashScreen"
import { LiveUpdates } from "@/components/live-updates"
import { OnboardingScreen } from "@/components/onboarding/onboarding-screen"
import { ProfileSetupGate } from "@/components/ProfileSetupGate"
import { SosFab } from "@/components/sos/sos-fab"
import { useOtaUpdates, useSplashBootstrap } from "@/lib/bootstrap-splash"
import { CLERK_PUBLISHABLE_KEY } from "@/lib/env"
import { useOnboarding } from "@/lib/onboarding"
import { QUERY_CACHE_BUSTER, queryClient, queryPersister } from "@/lib/query-client"
import { initSentry } from "@/lib/sentry"
import { ThemeProvider, useNavigationTheme } from "@/lib/theme"
import { darkColors, lightColors } from "@/lib/theme/palettes"
import { usePushRegistration } from "@/lib/use-push-registration"

/** A notification that cold-starts the app still gets Home behind it, so swiping back works. */
export const unstable_settings = { initialRouteName: "(tabs)" }

initSentry()
// Freeze blurred tabs (a mounted map above all) instead of letting them keep running.
enableFreeze(true)
// Required once at app root so the browser tab opened for Google OAuth
// (via useSSO) closes and hands control back to the app after redirect.
WebBrowser.maybeCompleteAuthSession()

function MissingConfigScreen({ message }: { message: string }) {
  const scheme = useColorScheme()
  const colors = scheme === "dark" ? darkColors : lightColors

  useEffect(() => {
    void SplashScreen.hideAsync()
  }, [])

  return (
    <View style={[configStyles.container, { backgroundColor: colors.bg }]}>
      <Text style={[configStyles.title, { color: colors.text }]}>Configuration required</Text>
      <Text style={[configStyles.body, { color: colors.mutedForeground }]}>{message}</Text>
    </View>
  )
}

const configStyles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 24,
    gap: 12,
  },
  title: { fontSize: 20, fontWeight: "600" },
  body: { fontSize: 15, lineHeight: 22 },
})

function PushRegistrationBridge({ children }: { children: React.ReactNode }) {
  usePushRegistration()
  return <>{children}</>
}

/** The sign-in screen is drawn under the intro, so finishing it fades straight there. Someone still signed in from
 * before (iOS keeps that through a reinstall) gets the app, and its tour, only after the intro. */
function UnderIntro({ intro, children }: { intro: React.ReactNode; children: React.ReactNode }) {
  const { isSignedIn } = useAuth()
  return (
    <>
      {intro && isSignedIn ? null : children}
      {intro ? (
        <Animated.View exiting={FadeOut.duration(240)} style={StyleSheet.absoluteFill} accessibilityViewIsModal>
          {intro}
        </Animated.View>
      ) : null}
    </>
  )
}

function AuthenticatedApp({
  children,
  publishableKey,
  intro,
}: {
  children: React.ReactNode
  publishableKey: string
  /** Covers the app on a new phone. */
  intro: React.ReactNode
}) {
  return (
    <ClerkProvider publishableKey={publishableKey} tokenCache={tokenCache}>
      <UnderIntro intro={intro}>
        <LiveUpdates />
        <PushRegistrationBridge>
          <AuthGate>
            <ProfileSetupGate>
              <AppTour>{children}</AppTour>
            </ProfileSetupGate>
          </AuthGate>
        </PushRegistrationBridge>
      </UnderIntro>
    </ClerkProvider>
  )
}

SplashScreen.preventAutoHideAsync().catch(() => {
  // Splash may already be hidden on fast refresh
})

function RootNavigator({
  ready,
  onboardingCompleted,
  onCompleteOnboarding,
}: {
  ready: boolean
  onboardingCompleted: boolean
  onCompleteOnboarding: () => void
}) {
  const { screenOptions, statusBarStyle } = useNavigationTheme()
  const router = useRouter()

  if (!ready) {
    return <BrandedSplashScreen />
  }

  const publishableKey = CLERK_PUBLISHABLE_KEY?.trim()
  if (!publishableKey?.startsWith("pk_")) {
    return (
      <MissingConfigScreen message="EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY was not set when this build was created. Add the driver Clerk publishable key and rebuild." />
    )
  }

  return (
    <AuthenticatedApp
      publishableKey={publishableKey}
      intro={onboardingCompleted ? null : <OnboardingScreen onDone={onCompleteOnboarding} />}
    >
      <StatusBar style={statusBarStyle} />
      <Stack
        screenOptions={{
          ...screenOptions,
          header: ({ options, navigation, back }) => (
            <StackHeader title={options.title} onBack={() => (back ? navigation.goBack() : router.replace("/"))} />
          ),
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false, animation: "fade" }} />
        <Stack.Screen name="sign-in" options={{ headerShown: false, animation: "fade", gestureEnabled: false }} />
        <Stack.Screen name="sign-up" options={{ headerShown: false, animation: "fade" }} />
        <Stack.Screen name="legal/[doc]" options={{ title: "Legal" }} />
        <Stack.Screen name="notifications" options={{ headerShown: false }} />
        <Stack.Screen name="search" options={{ headerShown: false }} />
        <Stack.Screen name="reports" options={{ title: "Reports" }} />
        <Stack.Screen name="payouts" options={{ headerShown: false }} />
        <Stack.Screen name="profile-setup" options={{ headerShown: false }} />
        <Stack.Screen name="settings/profile" options={{ title: "Personal info" }} />
        <Stack.Screen name="settings/account" options={{ title: "Verification and documents" }} />
        <Stack.Screen name="settings/security" options={{ title: "Sign-in and security" }} />
        <Stack.Screen name="settings/payout" options={{ title: "Payout details" }} />
        <Stack.Screen name="settings/change-payout" options={{ title: "Change payout details" }} />
        <Stack.Screen name="settings/preferences" options={{ title: "Preferences" }} />
        <Stack.Screen name="settings/data" options={{ title: "Your data" }} />
        <Stack.Screen name="settings/support/index" options={{ title: "Help" }} />
        <Stack.Screen name="settings/support/new" options={{ title: "New request" }} />
        <Stack.Screen name="settings/support/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="sos/index" options={{ title: "Get help now", animation: "slide_from_bottom" }} />
        <Stack.Screen name="sos/[id]" options={{ title: "Your report" }} />
        <Stack.Screen name="tour" options={{ headerShown: false }} />
      </Stack>
      {/* Overlays every screen. Mounted here rather than per-screen so a
          screen added later gets it for free — and inside AuthenticatedApp so
          it never renders for a signed-out user. */}
      <SosFab />
    </AuthenticatedApp>
  )
}

function RootLayout() {
  const [appReady, setAppReady] = useState(false)
  const {
    checked: onboardingChecked,
    completed: onboardingCompleted,
    complete: completeOnboarding,
  } = useOnboarding()
  const ready = appReady && onboardingChecked

  useSplashBootstrap(ready)
  useOtaUpdates(ready)

  useEffect(() => {
    const task = InteractionManager.runAfterInteractions(() => {
      setAppReady(true)
    })

    return () => task.cancel()
  }, [])

  // ThemeProvider must wrap every screen — including during splash — so hooks
  // like useThemeColors never run outside context (Expo Router / Fast Refresh).
  return (
    <SafeAreaProvider>
      <KeyboardProvider>
        <ThemeProvider>
          <AppErrorBoundary>
            <PersistQueryClientProvider
              client={queryClient}
              persistOptions={{
                persister: queryPersister,
                maxAge: 24 * 60 * 60 * 1000,
                buster: QUERY_CACHE_BUSTER,
                dehydrateOptions: {
                  // The persister round-trips query data through JSON. Any
                  // query holding a Date or a method (a Clerk resource's
                  // revoke(), say) comes back as a string / undefined and
                  // throws "undefined is not a function" the moment the
                  // screen renders it. Such queries opt out with
                  // `meta: { persist: false }`.
                  // (inlines TanStack's default success-only check rather than
                  // importing defaultShouldDehydrateQuery — the persist-client
                  // package resolves its own query-core copy, so the imported
                  // predicate's Query type doesn't match this one.)
                  shouldDehydrateQuery: (query) =>
                    query.meta?.persist !== false &&
                    query.state.status === "success",
                },
              }}
            >
              <RootNavigator
                ready={ready}
                onboardingCompleted={onboardingCompleted}
                onCompleteOnboarding={completeOnboarding}
              />
            </PersistQueryClientProvider>
          </AppErrorBoundary>
        </ThemeProvider>
      </KeyboardProvider>
    </SafeAreaProvider>
  )
}

export default Sentry.wrap(RootLayout)
