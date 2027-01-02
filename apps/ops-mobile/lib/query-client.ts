import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister"
import { QueryClient } from "@tanstack/react-query"
import type { OpsAccess } from "@workspace/ops-contracts"
import { serializeSaved } from "@workspace/ops-contracts/saved-queries"
import { createMMKV } from "react-native-mmkv"

/**
 * Bump this whenever a cached query's data shape changes in a way that would
 * break old cached entries (e.g. a field is renamed or removed). Changing it
 * invalidates all persisted cache on next launch.
 *
 * v3: payout runs saved by an older version can hold private reasons. Their `gcTime: 0` doesn't remove those, because a
 * query restored from the phone keeps the longer gcTime it was saved with.
 */
export const QUERY_CACHE_BUSTER = "v3"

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

const ACCESS_KEY = "access"
type SavedAccess = { userId: string } & OpsAccess
let access: SavedAccess | null = JSON.parse(storage.getString(ACCESS_KEY) ?? "null")

/**
 * The last role we were told, kept apart from the rest because it outlives the 24 hours that figures are kept for:
 * without it an outage looks like having no permissions. It only decides what is drawn. The API checks every request.
 */
export const savedAccess = (userId: string | null | undefined): OpsAccess | null => (access && access.userId === userId ? access : null)

export function saveAccess(next: SavedAccess | null) {
  access = next
  if (next) storage.set(ACCESS_KEY, JSON.stringify(next))
  else storage.remove(ACCESS_KEY)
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
  saveAccess(null)
  queryClient.clear()
  void queryPersister.removeClient()
}

/** For when our API is back after an outage. */
export const reloadFailed = () => queryClient.refetchQueries({ type: "active", predicate: (query) => query.state.status === "error" })
