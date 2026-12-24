import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Chip, EDGE, IconButton, LoadError, Pill, Text, TourTarget, radii, type, useUi } from "@workspace/mobile-ui"
import { marketsIn, MARKET_KEYS } from "@workspace/geo"
import { flightRange } from "@workspace/ops-contracts/campaign-flight"

import { SkeletonMapPanel } from "@/components/app/skeleton"
import { CustomerMap } from "@/components/maps/customer-map"
import type { MapLayers } from "@/components/maps/map-data"
import { campaignPill } from "@/lib/campaign-view"
import { useResolvedTheme } from "@/lib/theme"
import { formatCampaignError, useCampaigns } from "@/lib/use-campaigns"

/** Every live campaign's areas, or one campaign's when opened from it (`?campaign=4`). */
export default function MapScreen() {
  const ui = useUi()
  const dark = useResolvedTheme() === "dark"
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const id = Number(useLocalSearchParams<{ campaign?: string }>().campaign) || null
  const [layers, setLayers] = useState<MapLayers>({ coverage: true, routes: false, plays: false })
  const query = useCampaigns()

  const campaigns = query.data ?? []
  const one = id ? campaigns.find((c) => c.id === id) : undefined
  const live = campaigns.filter((c) => c.status === "approved" && c.flight_phase === "live")
  const shown = one ? [one] : live
  const running = MARKET_KEYS.filter((key) => shown.some((c) => marketsIn(c.market).includes(key)))
  const areas = running.join(", ")

  const title = one
    ? (one.name || "Untitled campaign")
    : live.length === 0
      ? "Nothing is live right now"
      : live.length === 1
        ? (live[0]!.name || "Untitled campaign")
        : `${live.length} live campaigns`
  const single = one ?? (live.length === 1 ? live[0] : undefined)
  const detail =
    shown.length === 0
      ? "The dashed areas are where you can advertise."
      : [areas || "No areas picked yet", single ? flightRange(single.starts_on, single.ends_on) : null].filter(Boolean).join(" · ")

  return (
    <View style={{ flex: 1, backgroundColor: ui.fill }}>
      <View style={{ flex: 1 }}>
        {query.data ? (
          // Areas and theme are drawn once, so a change of either starts a new map.
          <CustomerMap key={`${areas}-${dark}`} running={running} layers={layers} dark={dark} />
        ) : null}
      </View>

      <View
        style={{
          position: "absolute",
          top: insets.top + 12,
          left: EDGE,
          right: EDGE,
          flexDirection: "row",
          gap: 10,
        }}
      >
        <IconButton
          icon="chevron-left"
          label="Back"
          tone="card"
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/campaigns"))}
        />
        <View
          style={{
            flex: 1,
            minHeight: 48,
            justifyContent: "center",
            paddingHorizontal: 14,
            borderRadius: radii.button,
            backgroundColor: ui.card,
          }}
        >
          <Text style={{ ...type.row, textAlign: "center" }} accessibilityRole="header">
            {one ? "Where this campaign runs" : "Where your campaigns run"}
          </Text>
        </View>
      </View>

      <View
        style={{
          marginTop: -radii.sheet,
          padding: EDGE,
          paddingBottom: Math.max(insets.bottom, 16) + 4,
          gap: 12,
          borderTopLeftRadius: radii.sheet,
          borderTopRightRadius: radii.sheet,
          backgroundColor: ui.ground,
        }}
      >
        {query.data ? (
          <>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={type.section} numberOfLines={1}>
                  {title}
                </Text>
                <Text style={{ ...type.meta, color: ui.muted }}>{detail}</Text>
              </View>
              {single ? <Pill {...campaignPill(single)} /> : null}
            </View>
            <TourTarget id="map-layers" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {(
                [
                  ["coverage", "Areas"],
                  ["routes", "Routes"],
                  ["plays", "Proof of play"],
                ] as const
              ).map(([key, label]) => (
                <Chip
                  key={key}
                  label={label}
                  check
                  selected={layers[key]}
                  onPress={() => setLayers((now) => ({ ...now, [key]: !now[key] }))}
                />
              ))}
            </TourTarget>
            {layers.routes || layers.plays ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Pill label="Sample" />
                <Text style={{ ...type.meta, color: ui.muted, flex: 1 }}>
                  Routes and plays are example data for now.
                </Text>
              </View>
            ) : null}
          </>
        ) : query.isError ? (
          <LoadError message={formatCampaignError(query.error)} onRetry={() => void query.refetch()} />
        ) : (
          <SkeletonMapPanel />
        )}
      </View>
    </View>
  )
}
