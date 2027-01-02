import { savedNote } from "@workspace/ops-contracts/saved-queries"
import { watchService } from "@workspace/ops-contracts/service-status"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { AppState, StatusBar, View } from "react-native"
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context"

import { Icon } from "./controls"
import { useServiceState } from "./service-state"
import { Text } from "./text"
import { useUi } from "./theme"
import { EDGE, type } from "./tokens"

/**
 * Wraps the signed-in app. While the API is out it shows one thin bar above every screen, and keeps checking until it's
 * back; `onBack` then loads again what failed.
 */
export function ServiceBanner({ apiUrl, shown, onBack, children }: { apiUrl: string; shown: boolean; onBack: () => Promise<unknown>; children: ReactNode }) {
  const latest = useRef(onBack)
  useEffect(() => {
    latest.current = onBack
  })
  useEffect(() => {
    const service = watchService({ healthUrl: `${apiUrl}/v1/health`, onBack: () => latest.current() })
    const app = AppState.addEventListener("change", (status) => {
      if (status === "background") service.pause()
      else if (status === "active") service.resume()
    })
    return () => {
      app.remove()
      service.stop()
    }
  }, [apiUrl])

  const state = useServiceState()
  const insets = useSafeAreaInsets()
  const on = shown && state !== "up"
  return (
    <View style={{ flex: 1 }}>
      {on ? (
        <View
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          // The same dark in both themes, so the clock above it is always readable in white.
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            paddingTop: insets.top + 6,
            paddingBottom: 8,
            paddingHorizontal: EDGE,
            backgroundColor: "#1C1A17",
          }}
        >
          <StatusBar barStyle="light-content" />
          <Icon name={state === "down" ? "cloud-off" : "wifi-off"} size={15} color="#FAF9F7" />
          <Text style={{ ...type.meta, fontWeight: "600", color: "#FAF9F7", flexShrink: 1 }}>
            {state === "down" ? "Admobi is down right now. Reconnecting…" : "Can't reach Admobi. Reconnecting…"}
          </Text>
        </View>
      ) : null}
      {/* The bar already clears the notch, so the screens under it mustn't again. */}
      <SafeAreaInsetsContext.Provider value={on ? { ...insets, top: 0 } : insets}>
        <View style={{ flex: 1 }}>{children}</View>
      </SafeAreaInsetsContext.Provider>
    </View>
  )
}

/** "Updated 10 min ago · Reconnecting…", over figures that couldn't be refreshed. Draws nothing while they're current. */
export function SavedNote({ queries, color }: { queries: { data: unknown; isError: boolean; dataUpdatedAt: number }[]; color?: string }) {
  const ui = useUi()
  const state = useServiceState()
  const [now, setNow] = useState(Date.now)
  const text = savedNote(queries, state !== "up", now)
  // Also before there is anything to say: during an outage, figures become old while the screen is open.
  const ticking = text !== null || state !== "up"
  useEffect(() => {
    if (!ticking) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [ticking])
  if (!text) return null
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }}>
      <Icon name="clock" size={13} color={color ?? ui.muted} />
      <Text style={{ ...type.meta, color: color ?? ui.muted }}>{text}</Text>
    </View>
  )
}
