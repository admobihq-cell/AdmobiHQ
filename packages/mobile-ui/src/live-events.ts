import { nextLiveStep, parseSseChunk, type LiveEvent, type LiveOutcome, type LiveState } from "@workspace/ops-contracts"
import { fetch } from "expo/fetch"
import { useEffect, useRef } from "react"
import { AppState } from "react-native"

/**
 * Phone twin of `useLiveEvents` in packages/ui: one SSE stream with a bearer token, following the
 * same reconnect policy (`nextLiveStep`). The stream is dropped as soon as the app leaves the
 * screen, because the phone suspends it anyway; coming back reconnects and fires `onReconnect`.
 * It needs `expo/fetch`: React Native's own fetch can't read a response as it arrives.
 */
export function useLiveEvents(opts: {
  url: string | null
  getToken: () => Promise<string | null>
  onEvent: (event: LiveEvent) => void
  onReconnect?: () => void
}): void {
  const latest = useRef(opts)
  useEffect(() => {
    latest.current = opts
  })

  const { url } = opts
  useEffect(() => {
    if (!url) return
    let disabled = false
    let state: LiveState = { attempt: 0, authFailures: 0, gap: false }
    let controller: AbortController | null = null
    let retry: ReturnType<typeof setTimeout> | undefined

    async function connect() {
      if (disabled || controller) return
      const current = new AbortController()
      controller = current
      let startedAt = 0
      let outcome: LiveOutcome
      try {
        const token = await latest.current.getToken()
        if (current.signal.aborted) return
        const res = await fetch(url!, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          signal: current.signal,
        })
        if (res.status !== 200 || !res.body) {
          outcome = { kind: "http", status: res.status }
        } else {
          startedAt = Date.now()
          if (state.gap) latest.current.onReconnect?.()
          state = { ...state, gap: false }
          const reader = res.body.getReader()
          const decoder = new TextDecoder()
          let buffer = ""
          for (;;) {
            const { value, done } = await reader.read()
            if (done) break
            buffer += decoder.decode(value, { stream: true })
            const parsed = parseSseChunk(buffer)
            buffer = parsed.rest
            for (const event of parsed.events) latest.current.onEvent(event)
          }
          outcome = { kind: "ended", uptimeMs: Date.now() - startedAt }
        }
      } catch {
        outcome = { kind: "error", uptimeMs: startedAt ? Date.now() - startedAt : 0 }
      }
      // Dropped on purpose: whoever aborted it has already moved on.
      if (current.signal.aborted) return
      controller = null
      const { stop, delayMs, ...next } = nextLiveStep(outcome, state)
      state = next
      if (stop) disabled = true
      else retry = setTimeout(connect, delayMs)
    }

    const disconnect = () => {
      clearTimeout(retry)
      controller?.abort()
      controller = null
    }

    const sub = AppState.addEventListener("change", (status) => {
      if (status === "background") {
        disconnect()
        state = { ...state, gap: true }
      } else if (status === "active" && !controller) {
        clearTimeout(retry)
        state = { ...state, attempt: 0 }
        void connect()
      }
    })
    void connect()
    return () => {
      disabled = true
      sub.remove()
      disconnect()
    }
  }, [url])
}
