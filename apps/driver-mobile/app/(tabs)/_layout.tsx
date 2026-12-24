import type { BottomTabBarProps } from "@react-navigation/bottom-tabs"
import { TabBar, type IconName } from "@workspace/mobile-ui"
import { Tabs } from "expo-router"

import { usePlatformFlags } from "@/lib/flags"
import { useThemeColors } from "@/lib/theme"

const TABS: Record<string, { label: string; icon: IconName }> = {
  index: { label: "Home", icon: "home" },
  deliveries: { label: "Deliveries", icon: "package" },
  earnings: { label: "Earnings", icon: "credit-card" },
  routes: { label: "Routes", icon: "map" },
  settings: { label: "Account", icon: "user" },
}

function AppTabBar({ state, navigation }: BottomTabBarProps) {
  // Four tabs either way: Deliveries takes Routes' place once ops switch it on, and Routes moves to
  // Home. Both screens stay reachable by link.
  const hidden = usePlatformFlags().deliveries ? "routes" : "deliveries"
  return (
    <TabBar
      items={state.routes
        .filter((route) => route.name in TABS && route.name !== hidden)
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
      <Tabs.Screen name="deliveries" />
      <Tabs.Screen name="earnings" />
      <Tabs.Screen name="routes" />
      <Tabs.Screen name="settings" />
    </Tabs>
  )
}
