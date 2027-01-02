import { useQuery, useQueryClient } from "@tanstack/react-query"
import { mayHaveDefaultView, viewsFor, type ListFilters, type OpsListKey, type SavedViewDto } from "@workspace/ops-contracts"
import { useEffect, useState } from "react"

import { changeFilters, openFilters, withSearch, type ListState } from "@/lib/list-state"
import { useOpsClient } from "@/lib/ops-client"

const NONE: ListFilters = {}
const NO_NAMES: readonly string[] = []

/** Trimmed and capped as the API takes it. Postgres refuses a null byte. */
const tidy = (text: string) => text.replaceAll("\0", "").trim().slice(0, 200)

/** Your own saved filters for a list. */
export function useSavedViews(list: OpsListKey, fixed: ListFilters, enabled: boolean) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const queryKey = ["saved-views", list]
  const query = useQuery({ queryKey, queryFn: () => client.savedViews.list(list), staleTime: 60_000, enabled })
  return {
    items: viewsFor(query.data?.items ?? [], fixed),
    loading: query.isLoading,
    failed: query.isError && !query.data,
    retry: () => void query.refetch(),
    /** Shows a change at once, then reads the list again. Without one, just reads it: an answer may have been lost. */
    changed: (change?: (items: SavedViewDto[]) => SavedViewDto[]) => {
      if (change) queryClient.setQueryData<{ items: SavedViewDto[] }>(queryKey, (now) => now && { items: change(now.items) })
      void queryClient.invalidateQueries({ queryKey })
    },
  }
}

/**
 * The filters of a list in `OPS_LISTS`: what was chosen, or else your default view, or else `start`. `filters` decides
 * which rows match, so it goes to the list, a saved view and the export alike.
 */
export function useListView(
  key: OpsListKey,
  {
    fixed = NONE,
    start = NONE,
    wide = NO_NAMES,
    enabled = true,
  }: {
    /** Filters the screen itself sets, such as which kind of user it lists. */
    fixed?: ListFilters
    /** What the screen opens on when you have no default view. */
    start?: ListFilters
    /** Filters a new search ignores, and goes back to afterwards. */
    wide?: readonly string[]
    /** False when the screen shows something that isn't one of these lists. */
    enabled?: boolean
  } = {},
) {
  const views = useSavedViews(key, fixed, enabled)
  const usual = enabled && mayHaveDefaultView(key) ? views.items.find((view) => view.isDefault) : undefined
  // Null until something is chosen, so a default view that arrives late still opens, and never replaces a choice.
  const [chosen, setChosen] = useState<ListState | null>(null)
  const opening = openFilters(key, usual?.query ?? start, fixed)
  const state = chosen ?? opening

  // What is in the search box, until something else decides it.
  const [typed, setTyped] = useState<string | null>(null)
  useEffect(() => {
    if (typed === null) return
    const timer = setTimeout(() => setChosen((now) => now && withSearch(now, tidy(typed), wide)), 300)
    return () => clearTimeout(timer)
    // `wide` is a constant of the screen.
  }, [typed])

  const filters: ListFilters = { ...state.filters, ...fixed }
  return {
    key,
    fixed,
    filters,
    /** Chosen filters only, without the screen's own. */
    chosen: state.filters,
    dropped: state.dropped,
    /** Somebody, or the screen itself, narrowed the list. */
    filtered: Object.keys(state.filters).length > 0,
    /** Changes when the rows that match do. */
    rowsKey: JSON.stringify(Object.entries(filters).sort(([a], [b]) => a.localeCompare(b))),
    views,
    enabled,
    search: {
      text: typed ?? state.filters.search ?? "",
      setText: (text: string) => {
        setChosen((now) => now ?? state)
        setTyped(text.slice(0, 200))
      },
    },
    /** Sets filters, or takes them off with null. `search: null` empties the search box too. */
    change: (values: Record<string, string | null>) => {
      if ("search" in values) setTyped(null)
      setChosen((now) => changeFilters(now ?? state, values))
    },
    /** In place of everything chosen now. */
    open: (query: ListFilters) => {
      setTyped(null)
      setChosen(openFilters(key, query, fixed))
    },
    /** Keeps what is on screen when your default view changes. */
    stay: () => setChosen((now) => now ?? state),
  }
}
export type ListView = ReturnType<typeof useListView>
