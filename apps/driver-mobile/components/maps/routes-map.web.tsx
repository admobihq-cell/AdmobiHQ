import { useEffect, useMemo, useState } from "react"
import { View } from "react-native"

import { DEFAULT_BASEMAP, type BasemapId } from "@workspace/geo"
import { RoutesMapHeader } from "@/components/maps/routes-map-header"
import { buildMapHtml } from "@/components/maps/routes-map-html"
import { useThemedStyles, useResolvedTheme } from "@/lib/theme"

/**
 * Expo web cannot use react-native-webview or @maplibre/maplibre-react-native.
 * Render MapLibre GL JS in a browser iframe instead.
 */
export function RoutesMap() {
  const scheme = useResolvedTheme()
  const [basemap, setBasemap] = useState<BasemapId>(DEFAULT_BASEMAP)

  const styles = useThemedStyles((c) => ({
    root: {
      flex: 1,
      backgroundColor: c.bg,
    },
    mapWrap: {
      flex: 1,
      overflow: "hidden" as const,
      backgroundColor: c.muted,
    },
  }))

  const html = useMemo(
    () =>
      buildMapHtml({
        dark: scheme === "dark",
        basemap,
      }),
    [scheme, basemap],
  )

  const iframeSrc = useMemo(() => {
    if (typeof URL === "undefined" || typeof Blob === "undefined") return null
    const blob = new Blob([html], { type: "text/html" })
    return URL.createObjectURL(blob)
  }, [html])

  useEffect(() => {
    return () => {
      if (iframeSrc) URL.revokeObjectURL(iframeSrc)
    }
  }, [iframeSrc])

  return (
    <View style={styles.root}>
      <RoutesMapHeader basemap={basemap} onBasemapChange={setBasemap} />
      <View style={styles.mapWrap}>
        <iframe
          key={`${basemap}-${scheme}`}
          title="Admobi driver routes map"
          src={iframeSrc ?? undefined}
          srcDoc={iframeSrc ? undefined : html}
          style={{
            width: "100%",
            height: "100%",
            border: "none",
            display: "block",
          }}
          allow="fullscreen"
          referrerPolicy="no-referrer-when-downgrade"
        />
      </View>
    </View>
  )
}
