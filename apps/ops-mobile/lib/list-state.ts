import { readListFilters, type ListFilters, type OpsListKey } from "@workspace/ops-contracts"

/** The filters of a list on the phone. */
export type ListState = {
  filters: ListFilters
  /** Left out while a search looks through everything, and put back when it ends. */
  aside: ListFilters
  /** Filters of the view just opened that this list no longer has. */
  dropped: string[]
}

const without = (filters: ListFilters, names: readonly string[]): ListFilters =>
  Object.fromEntries(Object.entries(filters).filter(([name]) => !names.includes(name)))

export function openFilters(list: OpsListKey, query: ListFilters, fixed: ListFilters): ListState {
  const { filters, dropped } = readListFilters(list, query)
  return { filters: without(filters, Object.keys(fixed)), aside: {}, dropped }
}

/** `wide` names the filters a new search ignores, such as the stage of a queue. */
export function withSearch(state: ListState, text: string, wide: readonly string[]): ListState {
  const { search, ...rest } = state.filters
  if (text === (search ?? "")) return state
  if (!text) return { filters: { ...state.aside, ...rest }, aside: {}, dropped: [] }
  if (search) return { ...state, filters: { ...rest, search: text }, dropped: [] }
  const kept = without(rest, wide)
  return { filters: { ...kept, search: text }, aside: without(rest, Object.keys(kept)), dropped: [] }
}

/** Sets filters, or takes them off with null. */
export function changeFilters(state: ListState, values: Record<string, string | null>): ListState {
  const names = Object.keys(values)
  const set = Object.fromEntries(Object.entries(values).filter((entry): entry is [string, string] => entry[1] !== null))
  const filters = { ...without(state.filters, names), ...set }
  const aside = without(state.aside, names)
  return filters.search ? { filters, aside, dropped: [] } : { filters: { ...aside, ...filters }, aside: {}, dropped: [] }
}
