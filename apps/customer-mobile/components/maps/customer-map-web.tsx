import { useEffect, useRef, useState } from "react"
import { StyleSheet } from "react-native"
import { WebView } from "react-native-webview"

import { buildMapHtml, layersMessage } from "@/components/maps/customer-map-html"
import type { CoverageMapProps } from "@/components/maps/map-data"

/** MapLibre GL JS in a WebView: works in Expo Go, which has no native map. */
export function CustomerMapWeb(props: CoverageMapProps) {
  const ref = useRef<WebView>(null)
  // Built once: the screen remounts this when the areas or theme change, and layers go by message.
  const [html] = useState(() => buildMapHtml(props))
  const message = layersMessage(props.layers)

  useEffect(() => {
    ref.current?.injectJavaScript(`window.postMessage(${JSON.stringify(message)}, "*"); true;`)
  }, [message])

  return (
    <WebView
      ref={ref}
      originWhitelist={["*"]}
      source={{ html, baseUrl: "https://basemaps.cartocdn.com/" }}
      style={StyleSheet.absoluteFill}
      setSupportMultipleWindows={false}
    />
  )
}
