import { useAuth } from "@clerk/expo"
import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef } from "react"
import { useLiveEvents } from "@workspace/mobile-ui"
import { customerKeysForEvent } from "@workspace/ops-contracts"

import { EXPO_PUBLIC_API_URL } from "@/lib/env"

/** A bulk review publishes one event per campaign, about a second apart: wait for a quiet moment. */
const QUIET_MS = 1500
const MAX_WAIT_MS = 4000
/** Everything an event can touch, for after the stream was down. */
const LIVE_KEYS = [
  ["customer-notifications"],
  ["customer-analytics"],
  ["customer-campaigns"],
  ["customer-campaign"],
  ["customer-payment"],
  ["customer-support-case"],
  ["customer-support-cases"],
]

/** Refreshes whatever changed while the app is open. The alert itself is the phone's own push banner. */
export function LiveUpdates() {
  const { getToken, userId } = useAuth()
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
    url: userId && EXPO_PUBLIC_API_URL ? `${EXPO_PUBLIC_API_URL}/v1/customer/live` : null,
    getToken,
    onEvent: (event) => {
      for (const key of customerKeysForEvent(event)) pending.current.set(JSON.stringify(key), key)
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
