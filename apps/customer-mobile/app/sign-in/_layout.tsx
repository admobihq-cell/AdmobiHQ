import { Stack } from "expo-router"

import { useThemeColors } from "@/lib/theme"

/** Its own stack, so signing in replaces both screens at once and back can't return to them. */
export default function SignInLayout() {
  const colors = useThemeColors()
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />
}
