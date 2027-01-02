import { describe, expect, it } from "vitest"

import { keepSaved, savedNote, serializeSaved } from "./saved-queries"

const now = 1_000_000_000_000
const query = (state: object = {}, rest: object = {}) => ({
  gcTime: 1,
  ...rest,
  state: { data: { role: "admin" }, dataUpdatedAt: now - 60_000, error: null as unknown, ...state },
})

describe("keepSaved", () => {
  it("keeps data whose refresh failed", () => {
    expect(keepSaved(query({ error: new Error("Request failed (402)") }), now)).toBe(true)
    expect(keepSaved(query({ error: { status: 500 } }), now)).toBe(true)
  })
  it("drops what was never loaded, refused, too old or private", () => {
    expect(keepSaved(query({ data: undefined }), now)).toBe(false)
    expect(keepSaved(query({ error: { status: 403 } }), now)).toBe(false)
    expect(keepSaved(query({ dataUpdatedAt: now - 25 * 60 * 60_000 }), now)).toBe(false)
    expect(keepSaved(query({}, { gcTime: 0 }), now)).toBe(false)
    expect(keepSaved(query({}, { meta: { persist: false } }), now)).toBe(false)
  })
})

it("saves no trace of the failure, and keeps the age", () => {
  const saved = JSON.parse(
    serializeSaved({ timestamp: now, clientState: { mutations: [], queries: [{ queryHash: "me", state: { data: 1, dataUpdatedAt: 5, status: "error", error: new Error("x") } }] } }),
  )
  expect(saved.clientState.queries[0]).toMatchObject({ queryHash: "me", state: { data: 1, dataUpdatedAt: 5, status: "success", error: null } })
})

it("says how old the oldest unrefreshed figure is, and nothing while all are current", () => {
  const figure = (minutes: number, isError = true, data: unknown = 1) => ({ data, isError, dataUpdatedAt: now - minutes * 60_000 })
  expect(savedNote([figure(3, false)], false, now)).toBeNull()
  expect(savedNote([figure(0, false)], true, now)).toBeNull()
  expect(savedNote([figure(3, false)], true, now)).toBe("Updated 3 min ago · Reconnecting…")
  expect(savedNote([{ ...figure(0), data: undefined }], true, now)).toBeNull()
  expect(savedNote([figure(3), figure(10), figure(90, false)], false, now)).toBe("Updated 10 min ago · Couldn't refresh")
  expect(savedNote([figure(130)], false, now)).toBe("Updated 2 h ago · Couldn't refresh")
})
