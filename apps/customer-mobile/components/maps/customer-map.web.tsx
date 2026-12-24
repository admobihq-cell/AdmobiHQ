import { useEffect, useRef, useState } from "react"

import { buildMapHtml, layersMessage } from "@/components/maps/customer-map-html"
import type { CoverageMapProps } from "@/components/maps/map-data"

/** Expo web has neither react-native-webview nor the native map, so it uses an iframe. It loads
 * from a blob URL because MapLibre never fetches its tiles inside a `srcDoc` page. */
export function CustomerMap(props: CoverageMapProps) {
  const ref = useRef<HTMLIFrameElement>(null)
  const [src] = useState(() => URL.createObjectURL(new Blob([buildMapHtml(props)], { type: "text/html" })))
  const message = layersMessage(props.layers)

  useEffect(() => {
    ref.current?.contentWindow?.postMessage(message, "*")
  }, [message])

  return (
    <iframe
      ref={ref}
      title="Map of where your campaigns run"
      src={src}
      style={{ position: "absolute", width: "100%", height: "100%", border: "none" }}
    />
  )
}
