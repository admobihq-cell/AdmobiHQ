/** What the phone apps keep of their loaded data, so it can be shown when the API can't be reached. */

const SAVED_FOR_MS = 24 * 60 * 60_000

type SavedQuery = {
  gcTime: number
  meta?: Record<string, unknown>
  state: { data: unknown; dataUpdatedAt: number; error: unknown }
}

/**
 * Keeps what was loaded even when refreshing it failed since: the library's own rule drops it then, which is just when
 * it's needed. Not once we've been refused it, nor when a screen asked for it not to be kept: `gcTime: 0`, or
 * `meta: { persist: false }` for private details and for data that JSON would break, such as Clerk's own objects.
 */
export function keepSaved({ gcTime, meta, state }: SavedQuery, now = Date.now()): boolean {
  const status = (state.error as { status?: number } | null)?.status
  return (
    state.data !== undefined &&
    gcTime !== 0 &&
    meta?.persist !== false &&
    status !== 403 &&
    status !== 404 &&
    now - state.dataUpdatedAt < SAVED_FOR_MS
  )
}

/** Without the failure: read back, it would be an empty object that screens take for a new error. */
export function serializeSaved<T extends { clientState: { queries: { state: object }[] } }>(client: T): string {
  return JSON.stringify({
    ...client,
    clientState: {
      ...client.clientState,
      queries: client.clientState.queries.map((query) => ({
        ...query,
        state: { ...query.state, status: "success", error: null, fetchStatus: "idle", fetchFailureCount: 0, fetchFailureReason: null },
      })),
    },
  })
}

const ago = (ms: number) => {
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return "just now"
  return minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} h ago`
}

/**
 * How old the oldest figure is that couldn't be refreshed, or null when they're all current. A failure is only reported
 * once its retries are used up, so while the API is out anything over a minute old counts too.
 */
export function savedNote(queries: { data: unknown; isError: boolean; dataUpdatedAt: number }[], reconnecting: boolean, now: number): string | null {
  const old = queries
    .filter((query) => query.data !== undefined && (query.isError || (reconnecting && now - query.dataUpdatedAt >= 60_000)))
    .map((query) => query.dataUpdatedAt)
  if (old.length === 0) return null
  return `Updated ${ago(now - Math.min(...old))} · ${reconnecting ? "Reconnecting…" : "Couldn't refresh"}`
}
