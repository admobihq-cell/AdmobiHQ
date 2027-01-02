import { ACK_TARGET_SECONDS, type SafetyIncidentDto } from "@workspace/ops-contracts"
import { useSyncExternalStore } from "react"

import { needsAck } from "./respond"

/** How long an SOS has waited for someone to acknowledge it, and whether that's past the target. Null once it's been seen to. */
export function ackClock(incident: Pick<SafetyIncidentDto, "status" | "acknowledged_at" | "created_at">, now: number): { text: string; late: boolean } | null {
  if (!needsAck(incident)) return null
  // A phone whose clock runs behind would otherwise count up from a minus.
  const seconds = Math.max(0, Math.floor((now - Date.parse(incident.created_at)) / 1000))
  const late = seconds > ACK_TARGET_SECONDS
  const minutes = Math.floor(seconds / 60)
  const waited = minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m ${seconds % 60}s`
  return { text: late ? `Late: waiting ${waited}` : `Waiting ${waited}`, late }
}

// One timer for every clock on screen, and none when there are no clocks.
let now = Date.now()
let timer: ReturnType<typeof setInterval> | undefined
const clocks = new Set<() => void>()

function tick() {
  now = Date.now()
  clocks.forEach((redraw) => redraw())
}

function subscribe(redraw: () => void) {
  clocks.add(redraw)
  if (!timer) {
    now = Date.now()
    timer = setInterval(tick, 1000)
  }
  return () => {
    clocks.delete(redraw)
    if (clocks.size > 0) return
    clearInterval(timer)
    timer = undefined
  }
}

/** The time now, in ms, moving once a second. */
export const useSecond = () => useSyncExternalStore(subscribe, () => now, () => now)
