import { useRef, useState } from "react"
import { Image, StyleSheet } from "react-native"
import { WebView } from "react-native-webview"

import { SCREEN_IMAGES, VEHICLE_IMAGES, type OpsMapProps } from "@/components/maps/fleet-map-model"
import { buildOpsMapHtml } from "@/components/maps/ops-map-html"
import { useMapPage } from "@/components/maps/use-map-page"

const images = () =>
  Object.fromEntries(Object.entries({ ...VEHICLE_IMAGES, ...SCREEN_IMAGES }).map(([id, image]) => [id, Image.resolveAssetSource(image).uri]))

/** MapLibre GL JS in a WebView: works in Expo Go, which has no native map. */
export function OpsMapWeb(props: OpsMapProps) {
  const ref = useRef<WebView>(null)
  // Built once: the screen remounts this when the map style or theme changes.
  const [html] = useState(() => buildOpsMapHtml({ dark: props.dark, basemap: props.basemap, images: images() }))
  const receive = useMapPage(props, (message) =>
    ref.current?.injectJavaScript(`window.postMessage(${JSON.stringify(message)}, "*"); true;`),
  )

  return (
    <WebView
      ref={ref}
      originWhitelist={["*"]}
      source={{ html, baseUrl: "https://basemaps.cartocdn.com/" }}
      style={StyleSheet.absoluteFill}
      setSupportMultipleWindows={false}
      onMessage={(event) => receive(event.nativeEvent.data)}
    />
  )
}
