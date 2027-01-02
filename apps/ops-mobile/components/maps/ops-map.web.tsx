import { useEffect, useRef, useState } from "react"

import { SCREEN_IMAGES, VEHICLE_IMAGES, type OpsMapProps } from "@/components/maps/fleet-map-model"
import { buildOpsMapHtml } from "@/components/maps/ops-map-html"
import { useMapPage } from "@/components/maps/use-map-page"

/** On the web a required image is `{ uri }`; the page has a blob address, so it needs the full one. */
const images = () =>
  Object.fromEntries(
    Object.entries({ ...VEHICLE_IMAGES, ...SCREEN_IMAGES }).map(([id, image]) => [
      id,
      new URL((image as unknown as { uri: string }).uri, window.location.href).href,
    ]),
  )

/** Expo web has neither react-native-webview nor the native map, so it uses an iframe. It loads
 * from a blob URL because MapLibre never fetches its tiles inside a `srcDoc` page. */
export function OpsMap(props: OpsMapProps) {
  const ref = useRef<HTMLIFrameElement>(null)
  const [src] = useState(() =>
    URL.createObjectURL(
      new Blob([buildOpsMapHtml({ dark: props.dark, basemap: props.basemap, images: images() })], { type: "text/html" }),
    ),
  )
  const receive = useMapPage(props, (message) => ref.current?.contentWindow?.postMessage(message, "*"))

  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (event.source === ref.current?.contentWindow) receive(event.data)
    }
    window.addEventListener("message", listen)
    return () => window.removeEventListener("message", listen)
  })

  return (
    <iframe
      ref={ref}
      title="Network map"
      src={src}
      style={{ position: "absolute", width: "100%", height: "100%", border: "none" }}
    />
  )
}
