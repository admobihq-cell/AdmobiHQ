import type { BottomTabBarProps } from "@react-navigation/bottom-tabs"
import { Tabs } from "expo-router"
import { TabBar, type IconName } from "@workspace/mobile-ui"

import { useThemeColors } from "@/lib/theme"

/** Routes keep the web's paths, so a notification link opens the same page on either. */
const TABS: Record<string, { label: string; icon: IconName }> = {
  index: { label: "Home", icon: "home" },
  campaigns: { label: "Campaigns", icon: "volume-2" },
  billing: { label: "Wallet", icon: "credit-card" },
  settings: { label: "Account", icon: "user" },
}

function AppTabBar({ state, navigation }: BottomTabBarProps) {
  return (
    <TabBar
      items={state.routes
        .filter((route) => route.name in TABS)
        .map((route) => {
          const active = state.routes[state.index]?.key === route.key
          return {
            key: route.key,
            ...TABS[route.name]!,
            active,
            onPress: () => {
              const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true })
              if (!active && !event.defaultPrevented) navigation.navigate(route.name)
            },
          }
        })}
    />
  )
}

export default function TabsLayout() {
  const colors = useThemeColors()
  return (
    <Tabs
      tabBar={(props) => <AppTabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.bg } }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="campaigns" />
      <Tabs.Screen name="billing" />
      <Tabs.Screen name="settings" />
    </Tabs>
  )
}
