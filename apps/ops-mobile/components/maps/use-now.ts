import { useIsFocused } from "@react-navigation/native"
import { useEffect, useState } from "react"

const nowAt = (step: number) => Math.floor(Date.now() / 1000 / step) * step

/** Wall-clock seconds, rounded down to `step`. Stands still while another screen is on top. */
export function useNow(step: number): number {
  const [now, setNow] = useState(() => nowAt(step))
  const focused = useIsFocused()
  useEffect(() => {
    if (!focused) return
    // Checked more often than it changes, so the map and the panel switch ads together.
    const timer = setInterval(() => setNow(nowAt(step)), Math.min(step, 0.25) * 1000)
    return () => clearInterval(timer)
  }, [step, focused])
  return now
}
