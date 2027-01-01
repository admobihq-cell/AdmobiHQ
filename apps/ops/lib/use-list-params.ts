"use client"

import { useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"

import { OPS_LISTS, readListFilters, type ListFilters, type OpsListKey } from "@workspace/ops-contracts"

import type { SortingState } from "@/components/ui/data-table"
import { PAGE_SIZE_OPTIONS } from "@/components/ui/table-pagination"

type Mode = "push" | "replace"

/** Trimmed and capped as the API takes it. Postgres refuses a null byte. */
const tidy = (value: string) => value.replaceAll("\0", "").trim().slice(0, 200)

/** The filters in an address. `dropped` names the ones whose value this list doesn't know; anything else is ignored. */
function readAddress(list: OpsListKey, params: URLSearchParams, fixed: ListFilters) {
  const given: Record<string, string> = {}
  for (const name of Object.keys(OPS_LISTS[list].filters)) {
    const value = tidy(params.get(name) ?? "")
    if (value && !(name in fixed)) given[name] = value
  }
  return readListFilters(list, given)
}

const inNameOrder = (filters: ListFilters) => JSON.stringify(Object.entries(filters).sort(([a], [b]) => a.localeCompare(b)))

function writeAddress(change: (next: URLSearchParams) => void, mode: Mode) {
  // Read now, not at the last render: two changes close together must not undo each other.
  const next = new URLSearchParams(window.location.search)
  change(next)
  const query = next.toString() ? `?${next}` : ""
  if (query !== window.location.search)
    window.history[mode === "push" ? "pushState" : "replaceState"](null, "", query || window.location.pathname)
}

/** The same for a list with saved views. An empty address opens your default view, so "everything" is written as `all=1`. */
const writeList: typeof writeAddress = (change, mode) =>
  writeAddress((next) => {
    change(next)
    next.delete("all")
    if (next.toString() === "") next.set("all", "1")
  }, mode)

/** One value kept in the address, for a page that isn't one of the lists in `OPS_LISTS`. */
export function useAddressValue<T extends string>(name: string, fallback: T, allowed?: readonly string[]) {
  const params = useSearchParams()
  const given = params.get(name)
  const value = given && (!allowed || allowed.includes(given)) ? (given as T) : fallback
  const setValue = (next: T) =>
    writeAddress((address) => (next === fallback ? address.delete(name) : address.set(name, next)), "replace")
  return [value, setValue] as const
}

/** A search box: what is typed shows at once, and `save` puts it in the address a moment later. */
function useSearchBox(saved: string, save: (text: string) => void) {
  const [typed, setTyped] = useState(saved)
  const [seen, setSeen] = useState(saved)
  const [sent, setSent] = useState(saved)
  if (seen !== saved) {
    setSeen(saved)
    // Changed by Back or a saved view, not by typing.
    if (saved !== sent) {
      setTyped(saved)
      setSent(saved)
    }
  }
  useEffect(() => {
    const text = tidy(typed)
    if (text === saved) return
    const timer = setTimeout(() => {
      setSent(text)
      save(text)
    }, 300)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- save is new each render and reads the address when it runs
  }, [typed, saved])
  return {
    value: typed,
    onChange: (value: string) => setTyped(value.slice(0, 200)),
    /** The address is about to hold this, so stop waiting to write anything else. */
    set: (value: string) => {
      setTyped(value)
      setSent(value)
    },
  }
}

/** A search box kept in the address, for a page that isn't one of the lists in `OPS_LISTS`. */
export function useAddressSearch(name: string) {
  const [saved, save] = useAddressValue<string>(name, "")
  return useSearchBox(tidy(saved), save)
}

/**
 * A list's filters, page, rows per page and sorting, kept in the address: Back, refresh and a shared link all show
 * the same list. A value that makes no sense counts as not there.
 *
 * Writes go through the history API, as in customer-web's `useDashboardParams`: Next keeps `useSearchParams` in
 * step and nothing is fetched again on the server. Typing in the search box replaces; everything else can be undone
 * with Back.
 */
export function useListParams(
  key: OpsListKey,
  {
    pageSize: defaultSize = 25,
    sortable = [],
    fixed = {},
  }: {
    pageSize?: number
    /** Columns whose header sorts. */
    sortable?: readonly string[]
    /** Filters the page itself sets, such as which kind of user it lists. */
    fixed?: ListFilters
  } = {},
) {
  const params = useSearchParams()
  const { filters: chosen, dropped } = readAddress(key, params, fixed)
  /** Filters of the saved view just opened that no longer exist, for as long as the address holds the rest of it. */
  const [opened, setOpened] = useState<{ held: string; dropped: string[] } | null>(null)
  const viewDropped = opened?.held === inNameOrder(chosen) ? opened.dropped : []

  const rawPage = params.get("page") ?? ""
  const page = /^[1-9]\d{0,5}$/.test(rawPage) ? Number(rawPage) : 1
  const rawSize = Number(params.get("pageSize"))
  const pageSize = PAGE_SIZE_OPTIONS.includes(rawSize) ? rawSize : defaultSize
  const rawSort = params.get("sortBy") ?? ""
  const sorting: SortingState = sortable.includes(rawSort) ? [{ id: rawSort, desc: params.get("sortDir") !== "asc" }] : []

  const untouched = Object.keys(chosen).length === 0 && page === 1 && pageSize === defaultSize && sorting.length === 0
  const [fresh, setFresh] = useState(untouched)
  if (fresh && !untouched) setFresh(false)

  const names = Object.keys(OPS_LISTS[key].filters)
  /** Back to page 1, and without the values that meant nothing. */
  const restart = (next: URLSearchParams) => {
    next.delete("page")
    for (const name of dropped) next.delete(name)
    setOpened(null)
  }

  const setFilter = (name: string, value: string, mode: Mode = "push") =>
    writeList((next) => {
      restart(next)
      if (tidy(value)) next.set(name, tidy(value))
      else next.delete(name)
    }, mode)

  const search = useSearchBox(chosen.search ?? "", (text) => setFilter("search", text, "replace"))

  return {
    key,
    /** Everything that decides which rows match: send it to the list, a saved view and the export. */
    filters: { ...chosen, ...fixed } as ListFilters,
    fixed,
    dropped: [...new Set([...dropped, ...viewDropped])],
    page,
    pageSize,
    sorting,
    /** Somebody chose a filter. */
    filtered: Object.keys(chosen).length > 0,
    /**
     * Nothing was chosen since the page opened, so the rows the server sent with it still are this list. Coming
     * back to the bare list later must ask again: by then those rows are old.
     */
    fresh: fresh && untouched,
    /** Nothing in the address at all: the only time a default view opens by itself. */
    bare: params.toString() === "",
    /** Changes when the rows on screen do. */
    rowsKey: JSON.stringify([chosen, fixed, page, pageSize, sorting]),
    search: { value: search.value, onChange: search.onChange },
    setFilter,
    clearFilters: () => {
      search.set("")
      writeList((next) => {
        restart(next)
        for (const name of names) next.delete(name)
      }, "push")
    },
    /** Opens a saved view, or any other set of filters, in place of the ones chosen now. */
    openFilters: (query: ListFilters, mode: Mode = "push") => {
      const wanted = readListFilters(key, query)
      search.set(wanted.filters.search ?? "")
      writeList((next) => {
        for (const name of [...names, "page", "layout", "sortBy", "sortDir"]) next.delete(name)
        for (const [name, value] of Object.entries(wanted.filters)) if (!(name in fixed)) next.set(name, value)
      }, mode)
      const held = Object.fromEntries(Object.entries(wanted.filters).filter(([name]) => !(name in fixed)))
      setOpened({ held: inNameOrder(held), dropped: wanted.dropped })
    },
    /** Keeps an empty address from opening the default view. */
    stay: () => writeList(() => {}, "replace"),
    /** `correcting`: the page asked for doesn't exist, so Back shouldn't return to it. */
    setPage: (next: number, correcting = false) => {
      if (next === page) return
      writeList(
        (address) => (next === 1 ? address.delete("page") : address.set("page", String(next))),
        correcting ? "replace" : "push",
      )
    },
    setPageSize: (size: number) =>
      writeList((next) => {
        next.delete("page")
        if (size === defaultSize) next.delete("pageSize")
        else next.set("pageSize", String(size))
      }, "push"),
    onSortingChange: (update: SortingState | ((old: SortingState) => SortingState)) => {
      const [sort] = typeof update === "function" ? update(sorting) : update
      writeList((next) => {
        next.delete("page")
        if (sort) {
          next.set("sortBy", sort.id)
          next.set("sortDir", sort.desc ? "desc" : "asc")
        } else {
          next.delete("sortBy")
          next.delete("sortDir")
        }
      }, "push")
    },
  }
}
export type ListParams = ReturnType<typeof useListParams>
