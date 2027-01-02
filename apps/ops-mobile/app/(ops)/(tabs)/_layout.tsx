import type { BottomTabBarProps } from "@react-navigation/bottom-tabs"
import { TabBar, TabHeader, type IconName } from "@workspace/mobile-ui"
import { opsTabs, type OpsTab } from "@workspace/ops-contracts"
import { Tabs } from "expo-router"

import { AccessGate } from "@/components/app/access-gate"
import { HeaderActions } from "@/components/app/header-actions"
import { useCan, useOpsAccess } from "@/lib/ops-client"
import { useThemeColors } from "@/lib/theme"
import { useTabBadges } from "@/lib/use-tab-badges"

/** Without this the tabs behind a cold-started link open on the first name in the alphabet, Browse. */
export const unstable_settings = { initialRouteName: "dashboard" }

const TABS: Record<OpsTab, { label: string; icon: IconName }> = {
  dashboard: { label: "Overview", icon: "grid" },
  campaigns: { label: "Campaigns", icon: "monitor" },
  finances: { label: "Money", icon: "credit-card" },
  respond: { label: "Respond", icon: "life-buoy" },
  "tab-drivers": { label: "Drivers", icon: "users" },
  "tab-fleet": { label: "Fleet", icon: "truck" },
  "tab-leads": { label: "Leads", icon: "volume-2" },
  browse: { label: "Browse", icon: "menu" },
}

function AppTabBar({ state, navigation }: BottomTabBarProps) {
  const access = useOpsAccess()
  const can = useCan()
  const badges = useTabBadges()
  // Named for what it holds: someone with only one of the two never sees the other mentioned.
  const respond = can(["safety"]) ? (can(["support"]) ? "Respond" : "SOS") : "Support"
  // Two tabs out of five would say "no access". Until the role is known there is nothing true to draw here.
  if (access.loading || access.error) return null
  return (
    <TabBar
      items={opsTabs(access).flatMap((name) => {
        const route = state.routes.find((r) => r.name === name)
        if (!route) return []
        const active = state.routes[state.index]?.key === route.key
        return {
          key: route.key,
          ...TABS[name],
          ...(name === "respond" ? { label: respond } : null),
          badge: badges[name],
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
      initialRouteName="dashboard"
      tabBar={(props) => <AppTabBar {...props} />}
      screenOptions={{
        sceneStyle: { backgroundColor: colors.bg },
        header: ({ options, route }) => (
          <TabHeader title={options.title ?? ""}>
            <HeaderActions tab={route.name} />
          </TabHeader>
        ),
      }}
      screenLayout={({ children, route }) => <AccessGate route={route.name} needsRole>{children}</AccessGate>}
    >
      <Tabs.Screen name="dashboard" options={{ title: "Overview" }} />
      <Tabs.Screen name="campaigns" options={{ title: "Campaigns" }} />
      <Tabs.Screen name="finances" options={{ title: "Money" }} />
      <Tabs.Screen name="respond" options={{ title: "Respond" }} />
      <Tabs.Screen name="tab-drivers" options={{ title: "Drivers" }} />
      <Tabs.Screen name="tab-fleet" options={{ title: "Fleet partners" }} />
      <Tabs.Screen name="tab-leads" options={{ title: "Campaign leads" }} />
      <Tabs.Screen name="browse" options={{ title: "Browse" }} />
    </Tabs>
  )
}
