import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister"
import { QueryClient } from "@tanstack/react-query"
import { serializeSaved } from "@workspace/ops-contracts/saved-queries"
import { createMMKV } from "react-native-mmkv"

/**
 * Bump this whenever a cached query's data shape changes in a way that would
 * break old cached entries (e.g. a field is renamed or removed). Changing it
 * invalidates all persisted cache on next launch.
 */
export const QUERY_CACHE_BUSTER = "v4"

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 2 * 60_000,
      // Must be >= the persister's maxAge (24h) so TanStack Query doesn't
      // garbage-collect cached data in memory before it can be persisted
      // or reused on the next cold start.
      gcTime: 24 * 60 * 60 * 1000,
      retry: 1,
      refetchIntervalInBackground: false,
    },
  },
})

const storage = createMMKV({ id: "query-cache" })

export const queryPersister = createSyncStoragePersister({
  serialize: serializeSaved,
  storage: {
    getItem: (key) => storage.getString(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.remove(key),
  },
})

/**
 * Forgets everything loaded so far, and reloads what's on screen. Not `clear()`: that also drops
 * queries a mounted screen is waiting on, and nothing ever restarts those.
 */
export function resetQueryCache() {
  queryClient.removeQueries({ predicate: (query) => query.getObserversCount() === 0 })
  queryClient.getMutationCache().clear()
  void queryPersister.removeClient()
  return queryClient.resetQueries()
}

const OWNER_KEY = "owner"

/**
 * The cache is saved on the phone, so it must not outlive the account it belongs to: the next
 * person to sign in would see the last one's figures until the refetch lands. AuthGate calls this
 * with whoever is signed in (null when nobody is). The first run only records the owner, because
 * the buster has already dropped anything saved before owners were tracked.
 */
export function claimQueryCache(userId: string | null) {
  const owner = storage.getString(OWNER_KEY)
  const next = userId ?? ""
  if (owner === next) return
  storage.set(OWNER_KEY, next)
  if (owner === undefined) return
  void resetQueryCache()
}

/** For when our API is back after an outage. */
export const reloadFailed = () => queryClient.refetchQueries({ type: "active", predicate: (query) => query.state.status === "error" })
