import { useAuth } from "@clerk/clerk-expo"
import { useQueryClient } from "@tanstack/react-query"
import { useLiveEvents } from "@workspace/mobile-ui"
import { opsKeysForEvent } from "@workspace/ops-contracts"
import { useEffect, useRef } from "react"

import { DESIGN_PREVIEW } from "@/lib/env"
import { API_URL } from "@/lib/ops-client"

/** Events often come in bursts: wait for a quiet moment, but not for long. */
const QUIET_MS = 1500
const MAX_WAIT_MS = 4000
/** Everything an event can touch, for catching up after a gap. */
const LIVE_KEYS = [["safety"], ["campaigns"], ["support"], ["driver-applications"], ["entities"], ["ops-finance"], ["billing-documents"], ["ops-unseen-payments"], ["ops-action-queue"], ["stats"], ["ops-pauses"]]

/** Refreshes whatever changed while the app is open. The alert itself is the phone's own push banner. */
export function LiveUpdates() {
  const { getToken, isSignedIn } = useAuth()
  const queryClient = useQueryClient()
  const pending = useRef(new Map<string, unknown[]>())
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const firstAt = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])

  function flush() {
    firstAt.current = 0
    for (const queryKey of pending.current.values()) void queryClient.invalidateQueries({ queryKey })
    pending.current.clear()
  }

  useLiveEvents({
    url: isSignedIn && !DESIGN_PREVIEW ? `${API_URL}/v1/ops/live` : null,
    getToken: () => getToken(),
    onEvent: (event) => {
      for (const key of opsKeysForEvent(event)) pending.current.set(JSON.stringify(key), key)
      if (!pending.current.size) return
      const now = Date.now()
      if (!firstAt.current) firstAt.current = now
      clearTimeout(timer.current)
      timer.current = setTimeout(flush, Math.max(0, Math.min(QUIET_MS, firstAt.current + MAX_WAIT_MS - now)))
    },
    onReconnect: () => {
      for (const queryKey of LIVE_KEYS) void queryClient.invalidateQueries({ queryKey })
    },
  })
  return null
}
