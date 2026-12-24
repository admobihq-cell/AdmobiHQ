import { useMemo, useState } from "react"
import { Platform, StyleSheet, View } from "react-native"
import { WebView } from "react-native-webview"

import { DEFAULT_BASEMAP, type BasemapId } from "@workspace/geo"
import { RoutesMapHeader } from "@/components/maps/routes-map-header"
import { buildMapHtml } from "@/components/maps/routes-map-html"
import { useThemedStyles, useResolvedTheme } from "@/lib/theme"

/** MapLibre GL JS in a WebView — works in Expo Go without native MapLibre. */
export function RoutesMapWeb() {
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

  return (
    <View style={styles.root}>
      <RoutesMapHeader
        basemap={basemap}
        onBasemapChange={setBasemap}
      />
      <View style={styles.mapWrap}>
        <WebView
          key={`${basemap}-${scheme}`}
          originWhitelist={["*"]}
          source={{
            html,
            baseUrl: "https://basemaps.cartocdn.com/",
          }}
          style={StyleSheet.absoluteFillObject}
          javaScriptEnabled
          domStorageEnabled
          allowFileAccess
          mixedContentMode="always"
          setSupportMultipleWindows={false}
          androidLayerType={Platform.OS === "android" ? "hardware" : undefined}
        />
      </View>
    </View>
  )
}
