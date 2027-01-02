import { ClerkProvider, useAuth, useUser } from "@clerk/clerk-expo"
import { tokenCache } from "@clerk/clerk-expo/token-cache"
import * as Sentry from "@sentry/react-native"
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client"
import { Stack, useRouter, useSegments } from "expo-router"
import * as SplashScreen from "expo-splash-screen"
import { StatusBar } from "expo-status-bar"
import { useEffect, useState } from "react"
import { StyleSheet, useColorScheme, View } from "react-native"
import { ServiceBanner, StackHeader, Text } from "@workspace/mobile-ui"
import { keepSaved } from "@workspace/ops-contracts/saved-queries"
import Animated, { FadeOut } from "react-native-reanimated"
import { KeyboardProvider } from "react-native-keyboard-controller"
import { SafeAreaProvider } from "react-native-safe-area-context"

import { AppErrorBoundary } from "@/components/AppErrorBoundary"
import { BrandedSplashScreen } from "@/components/BrandedSplashScreen"
import { OnboardingScreen } from "@/components/onboarding/onboarding-screen"
import { getPrimaryEmail, isOpsStaffEmail } from "@/lib/auth"
import { authRedirect } from "@/lib/auth-route"
import { useOtaUpdates, useSplashBootstrap } from "@/lib/bootstrap-splash"
import { useOnboarding } from "@/lib/onboarding"
import { ThemeProvider, useNavigationTheme } from "@/lib/theme"
import { darkColors, lightColors } from "@/lib/theme/palettes"

import { useOpsPushNotifications } from "@/lib/use-ops-push"
import { configurePushNotificationHandler } from "@/lib/push-notifications"
import { initSentry } from "@/lib/sentry"
import { API_URL, CLERK_PUBLISHABLE_KEY, DESIGN_PREVIEW } from "@/lib/env"
import { QUERY_CACHE_BUSTER, claimQueryCache, queryClient, queryPersister, reloadFailed } from "@/lib/query-client"

initSentry()
configurePushNotificationHandler()

SplashScreen.preventAutoHideAsync().catch(() => {
  // Splash may already be hidden on fast refresh
})

function MissingConfigScreen({ message }: { message: string }) {
  const scheme = useColorScheme()
  const colors = scheme === "dark" ? darkColors : lightColors

  useEffect(() => {
    void SplashScreen.hideAsync()
  }, [])

  return (
    <View style={[configStyles.container, { backgroundColor: colors.bg }]}>
      <Text style={[configStyles.title, { color: colors.text }]}>
        Configuration required
      </Text>
      <Text style={[configStyles.body, { color: colors.mutedForeground }]}>
        {message}
      </Text>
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
  title: {
    fontSize: 20,
    fontWeight: "700",
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
  },
})

function AuthGate({ children }: { children: React.ReactNode }) {
  const { isLoaded, isSignedIn, userId } = useAuth()
  const { user, isLoaded: userLoaded } = useUser()
  const { colors } = useNavigationTheme()
  const segments = useSegments()
  const router = useRouter()
  // Reopened after Android's back button, Clerk is already loaded on the very first render, before the router
  // can navigate; a redirect then throws. Wait one render.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const authReady = mounted && isLoaded && userLoaded
  const [opened, setOpened] = useState(false)
  const {
    checked: onboardingChecked,
    completed: onboardingCompleted,
    complete: completeOnboarding,
  } = useOnboarding()

  useSplashBootstrap(authReady)
  useOtaUpdates(authReady)

  const email = getPrimaryEmail(
    user?.emailAddresses,
    user?.primaryEmailAddressId,
  )
  const isStaff = isOpsStaffEmail(email)

  useOpsPushNotifications(Boolean(isSignedIn && isStaff))

  const section: string | undefined = segments[0]
  const redirect = authRedirect({ signedIn: Boolean(isSignedIn), staff: isStaff, section })

  useEffect(() => {
    if (isLoaded) claimQueryCache(userId ?? null)
  }, [isLoaded, userId])

  // First staff sign-in on this device: a one-time orientation before the dashboard.
  const staffSignedIn = Boolean(isSignedIn && isStaff)
  const orienting = authReady && staffSignedIn && onboardingChecked && !onboardingCompleted
  const settled = authReady && (!staffSignedIn || (onboardingChecked && onboardingCompleted))

  useEffect(() => {
    if (settled && redirect && !DESIGN_PREVIEW) router.replace(redirect)
  }, [settled, redirect, router])

  if (DESIGN_PREVIEW) {
    return (
      <ServiceBanner apiUrl={API_URL} shown onBack={reloadFailed}>
        {children}
      </ServiceBanner>
    )
  }

  if (orienting) {
    return (
      <OnboardingScreen
        onDone={() => {
          setOpened(false)
          completeOnboarding()
        }}
      />
    )
  }

  // Once a screen has been shown the navigator stays mounted. Clerk reports "not loaded" for a moment whenever the
  // session changes, and unmounting for that flashed the splash and a loading screen mid sign-in.
  if (settled && !redirect && !opened) setOpened(true)

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {opened ? (
        <ServiceBanner apiUrl={API_URL} shown={staffSignedIn} onBack={reloadFailed}>
          {children}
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

function RootNavigator() {
  const { screenOptions, statusBarStyle } = useNavigationTheme()
  const router = useRouter()

  return (
    <>
      <StatusBar style={statusBarStyle} />
      <AuthGate>
        <Stack screenOptions={{ ...screenOptions, animation: "fade" }}>
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen
            name="sign-in"
            options={{ title: "Sign in", headerShown: false }}
          />
          <Stack.Screen
            name="sign-up"
            options={{ title: "Create account", headerShown: false }}
          />
          <Stack.Screen name="(ops)" options={{ headerShown: false }} />
          <Stack.Screen name="(customer)" options={{ headerShown: false }} />
          <Stack.Screen
            name="legal/[doc]"
            options={{
              animation: "default",
              header: ({ options, navigation, back }) => (
                <StackHeader title={options.title} onBack={() => (back ? navigation.goBack() : router.replace("/"))} />
              ),
            }}
          />
          <Stack.Screen
            name="onboarding-replay"
            options={{ headerShown: false, presentation: "fullScreenModal" }}
          />
        </Stack>
      </AuthGate>
    </>
  )
}

function RootLayout() {
  const clerkKey = CLERK_PUBLISHABLE_KEY?.trim()

  if (!clerkKey?.startsWith("pk_")) {
    return (
      <SafeAreaProvider>
        <MissingConfigScreen message="EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY was not set when this APK was built. In the Expo dashboard, open the admobihq-ops project → Environment variables → preview, add the Clerk publishable key, then run eas build again." />
      </SafeAreaProvider>
    )
  }

  return (
    <SafeAreaProvider>
      <KeyboardProvider>
        <ThemeProvider>
          <AppErrorBoundary>
            <ClerkProvider publishableKey={clerkKey} tokenCache={tokenCache}>
              <PersistQueryClientProvider
                client={queryClient}
                persistOptions={{
                  persister: queryPersister,
                  maxAge: 24 * 60 * 60 * 1000,
                  buster: QUERY_CACHE_BUSTER,
                  dehydrateOptions: { shouldDehydrateQuery: (query) => keepSaved(query) },
                }}
              >
                <RootNavigator />
              </PersistQueryClientProvider>
            </ClerkProvider>
          </AppErrorBoundary>
        </ThemeProvider>
      </KeyboardProvider>
    </SafeAreaProvider>
  )
}

export default Sentry.wrap(RootLayout)
