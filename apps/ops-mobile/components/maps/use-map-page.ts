import { useEffect, useState } from "react"

import { useFleetMap, type FleetShapes, type OpsMapProps } from "@/components/maps/fleet-map-model"
import { drawMessage, moveMessage, readPageMessage } from "@/components/maps/ops-map-html"

/** Runs the map page in a WebView or an iframe: `send` posts to it, the returned function takes what it posts back. */
export function useMapPage(props: OpsMapProps, send: (message: string) => void) {
  const [ready, setReady] = useState(false)
  const shapes = useFleetMap(props, ready, (move) => send(moveMessage(move)))
  useSend("zones", shapes, ready, send)
  useSend("names", shapes, ready, send)
  useSend("route", shapes, ready, send)
  useSend("vehicles", shapes, ready, send)
  useSend("me", shapes, ready, send)

  return (data: unknown) => {
    const message = readPageMessage(data)
    if (!message) return
    if ("ready" in message) setReady(true)
    else if ("drag" in message) props.onDrag()
    else props.onSelect(message.select)
  }
}

/** Sends one source again only when it has changed: vehicles do five times a second, the rest rarely. */
function useSend(id: keyof FleetShapes, shapes: FleetShapes, ready: boolean, send: (message: string) => void) {
  const shape = shapes[id]
  useEffect(() => {
    if (ready) send(drawMessage({ [id]: shape }))
    // Without `send` in the list: it only wraps a ref
  }, [id, shape, ready])
}
