import { expect, it } from "vitest"

import { changeFilters, openFilters, withSearch } from "./list-state"

const QUEUE = { status: "submitted", sort: "oldest" }
const WIDE = ["status", "sort"]
const at = (filters: Record<string, string>) => openFilters("campaigns", filters, {})

it("opens a view's filters and names the ones this list no longer has", () => {
  const view = { status: "submitted", market: "Atlantis", colour: "red" }
  expect(openFilters("campaigns", view, {})).toEqual({ filters: { status: "submitted" }, aside: {}, dropped: ["market", "colour"] })
})

it("leaves the page's own filter out of what was chosen", () => {
  expect(openFilters("users", { type: "drivers", search: "ann" }, { type: "drivers" })).toEqual({ filters: { search: "ann" }, aside: {}, dropped: [] })
})

it("searches through everything, then goes back to the queue", () => {
  const searching = withSearch(at({ ...QUEUE, market: "CBD" }), "tusker", WIDE)
  expect(searching.filters).toEqual({ market: "CBD", search: "tusker" })
  const more = withSearch(searching, "tusker lite", WIDE)
  expect(more.filters).toEqual({ market: "CBD", search: "tusker lite" })
  expect(withSearch(more, "", WIDE).filters).toEqual({ ...QUEUE, market: "CBD" })
})

it("keeps the status of a view that has both a status and a search", () => {
  const view = at({ status: "approved", search: "tusker" })
  expect(withSearch(view, "tuskers", WIDE).filters).toEqual({ status: "approved", search: "tuskers" })
  expect(withSearch(view, "", WIDE).filters).toEqual({ status: "approved" })
})

it("does nothing for the words already being searched for", () => {
  const state = at({ search: "a" })
  expect(withSearch(state, "a", WIDE)).toBe(state)
  const none = at(QUEUE)
  expect(withSearch(none, "", WIDE)).toBe(none)
})

it("uses the status just chosen, not the one set aside by a search", () => {
  const searching = withSearch(at(QUEUE), "tusker", WIDE)
  expect(changeFilters(searching, { search: null, status: null, sort: null }).filters).toEqual({})
  expect(changeFilters(searching, { search: null, status: "approved" }).filters).toEqual({ status: "approved", sort: "oldest" })
  // An area chosen while searching narrows the search, and the queue still comes back after it.
  const narrowed = changeFilters(searching, { market: "CBD" })
  expect(narrowed.filters).toEqual({ search: "tusker", market: "CBD" })
  expect(withSearch(narrowed, "", WIDE).filters).toEqual({ ...QUEUE, market: "CBD" })
})

it("forgets what a view had dropped once the filters change", () => {
  const opened = openFilters("campaigns", { market: "Atlantis" }, {})
  expect(changeFilters(opened, { market: "CBD" }).dropped).toEqual([])
  expect(withSearch(opened, "x", WIDE).dropped).toEqual([])
})
