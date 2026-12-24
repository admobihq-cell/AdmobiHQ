import { View } from "react-native"
import { BASEMAP_ORDER, BASEMAP_PRESETS, type BasemapId } from "@workspace/geo"
import { Chip, EDGE, useUi } from "@workspace/mobile-ui"

/** Which kind of map to show. */
export function RoutesMapHeader({ basemap, onBasemapChange }: { basemap: BasemapId; onBasemapChange: (id: BasemapId) => void }) {
  const ui = useUi()
  return (
    <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: EDGE, paddingBottom: 10, backgroundColor: ui.ground }}>
      {BASEMAP_ORDER.map((id) => (
        <Chip key={id} label={BASEMAP_PRESETS[id].label} selected={basemap === id} onPress={() => onBasemapChange(id)} />
      ))}
    </View>
  )
}
