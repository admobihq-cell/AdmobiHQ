import { useFocusEffect } from "@react-navigation/native"
import { BASEMAP_ORDER, BASEMAP_PRESETS, DEFAULT_BASEMAP, type BasemapId } from "@workspace/geo"
import { ADS, VEHICLES, vehicleBySlug, type AdId, type LngLat } from "@workspace/geo/demo-fleet"
import { IconButton, Segmented, radii, useUiContext } from "@workspace/mobile-ui"
import * as Location from "expo-location"
import { useLocalSearchParams } from "expo-router"
import { useCallback, useState } from "react"
import { Alert, BackHandler, ScrollView, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { CampaignDetails, FleetOverview, VehicleCard, VehicleDetails, type PanelTab } from "@/components/maps/fleet-panel"
import { OpsMap } from "@/components/maps/ops-map"
import { usePageHeader } from "@/lib/page-header"

/** The website's links: ?vehicle=KDH-482T opens a vehicle, ?campaign=savanna-air a campaign. */
export default function MapScreen() {
  usePageHeader("Network map")
  const { vehicle, campaign } = useLocalSearchParams<{ vehicle?: string; campaign?: string }>()
  // Starts over when another link is opened on top of this one.
  return <NetworkMap key={`${vehicle}-${campaign}`} vehicle={vehicle} campaign={campaign} />
}

/** The simulated fleet above, and the list or whatever is open below. */
function NetworkMap({ vehicle, campaign }: { vehicle?: string; campaign?: string }) {
  const { colors: ui, mode } = useUiContext()
  const insets = useSafeAreaInsets()
  const [selectedId, setSelectedId] = useState(() => (vehicle ? (vehicleBySlug(vehicle)?.id ?? null) : null))
  const [expanded, setExpanded] = useState(selectedId !== null)
  const [following, setFollowing] = useState(true)
  const [campaignId, setCampaignId] = useState<AdId | null>(() =>
    campaign && Object.hasOwn(ADS, campaign) ? (campaign as AdId) : null,
  )
  const [tab, setTab] = useState<PanelTab>(campaignId ? "campaigns" : "vehicles")
  const [basemap, setBasemap] = useState<BasemapId>(DEFAULT_BASEMAP)
  const [full, setFull] = useState(false)
  const [me, setMe] = useState<LngLat | null>(null)
  const [locating, setLocating] = useState(false)
  const selected = VEHICLES.find((v) => v.id === selectedId) ?? null

  const select = (id: string | null) => {
    setSelectedId(id)
    setExpanded(false)
    if (id) setFull(false)
  }
  const expand = (id: string) => {
    setSelectedId(id)
    setExpanded(true)
    setFollowing(true)
    setFull(false)
  }
  const pickCampaign = (id: AdId | null) => {
    setCampaignId(id)
    select(null)
  }

  // Android's back button closes what's open before it leaves the map, like Esc on the website.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        if (full) setFull(false)
        else if (expanded) setExpanded(false)
        else if (selectedId) setSelectedId(null)
        else if (campaignId) setCampaignId(null)
        else return false
        return true
      })
      return () => sub.remove()
    }, [full, expanded, selectedId, campaignId]),
  )

  const locate = async () => {
    setLocating(true)
    try {
      const { granted } = await Location.requestForegroundPermissionsAsync()
      if (!granted) {
        Alert.alert("Location is off", "Allow location for Admobi Ops in your phone's settings to see where you are.")
        return
      }
      const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
      setFollowing(false)
      setMe([coords.longitude, coords.latitude])
    } catch {
      Alert.alert("Couldn't find you", "Check that location is on, then try again.")
    } finally {
      setLocating(false)
    }
  }

  const view = selected ? `${selected.id}-${expanded}` : (campaignId ?? "overview")
  return (
    <View style={{ flex: 1, backgroundColor: ui.ground }}>
      <View style={{ flex: 1, overflow: "hidden", backgroundColor: ui.fill }}>
        <OpsMap
          key={`${basemap}-${mode}`}
          basemap={basemap}
          dark={mode === "dark"}
          selectedId={selectedId}
          campaignId={campaignId}
          following={expanded && following}
          me={me}
          onSelect={select}
          onDrag={() => setFollowing(false)}
        />
        <View
          pointerEvents="box-none"
          style={{ position: "absolute", top: 10, left: 12, right: 12, flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" }}
        >
          <View style={{ borderRadius: radii.compact, borderWidth: 1, borderColor: ui.border }}>
            <Segmented
              value={basemap}
              onChange={setBasemap}
              options={BASEMAP_ORDER.map((id) => ({ value: id, label: BASEMAP_PRESETS[id].label }))}
            />
          </View>
          <View style={{ gap: 10 }}>
            <IconButton
              tone="card"
              icon={full ? "minimize-2" : "maximize-2"}
              label={full ? "Show the list" : "Make the map bigger"}
              onPress={() => setFull(!full)}
            />
            <IconButton tone="card" icon="navigation" label="Show where I am" disabled={locating} onPress={locate} />
          </View>
        </View>
      </View>
      {full ? null : (
        <ScrollView
          key={view}
          style={{
            // The quick look is only as tall as it needs to be, which leaves more map.
            ...(selected && !expanded ? { flexGrow: 0, maxHeight: "62%" } : { flexGrow: 0, height: "58%" }),
            borderTopWidth: 1,
            borderTopColor: ui.border,
            backgroundColor: ui.ground,
          }}
          contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
        >
          {selected && expanded ? (
            <VehicleDetails
              vehicle={selected}
              following={following}
              onFollow={() => setFollowing(!following)}
              onBack={() => select(null)}
              backLabel={campaignId ? `Back to ${ADS[campaignId].brand}` : "All vehicles"}
            />
          ) : selected ? (
            <VehicleCard vehicle={selected} onExpand={() => expand(selected.id)} onClose={() => select(null)} />
          ) : campaignId ? (
            <CampaignDetails adId={campaignId} onBack={() => pickCampaign(null)} onPickVehicle={expand} />
          ) : (
            <FleetOverview
              tab={tab}
              onTab={setTab}
              onSelect={select}
              onExpand={expand}
              onPickCampaign={pickCampaign}
            />
          )}
        </ScrollView>
      )}
    </View>
  )
}
