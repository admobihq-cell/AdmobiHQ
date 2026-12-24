import { StackHeader } from "@workspace/mobile-ui"
import { Stack, useRouter } from "expo-router"

import { AppTour } from "@/components/app-tour"
import { AccessGate } from "@/components/app/access-gate"
import { LiveUpdates } from "@/components/live-updates"
import { useNavigationTheme } from "@/lib/theme"

/** A notification that cold-starts the app still gets the tabs behind it, so swiping back works. */
export const unstable_settings = { initialRouteName: "(tabs)" }

/** The tabs, with every other screen pushed over them on one stack: swiping back always works. */
export default function OpsLayout() {
  const { screenOptions } = useNavigationTheme()
  const router = useRouter()
  return (
    <AppTour>
      <LiveUpdates />
      <Stack
        screenOptions={{
          ...screenOptions,
          header: ({ options, navigation, back }) => (
            <StackHeader title={options.title} onBack={() => (back ? navigation.goBack() : router.replace("/(ops)/dashboard"))} />
          ),
        }}
        screenLayout={({ children, route }) => <AccessGate route={route.name}>{children}</AccessGate>}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      </Stack>
    </AppTour>
  )
}
