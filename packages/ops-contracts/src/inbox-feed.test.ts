import { describe, expect, it } from "vitest"

import { ANNOUNCEMENT_PAGE, mergeFeeds, nextAnnouncementCursor } from "./inbox-feed"

const page = (from: number) => Array.from({ length: ANNOUNCEMENT_PAGE }, (_, i) => ({ id: from - i }))
const item = (id: string, day: number) => ({ id, createdAt: `2026-12-${String(day).padStart(2, "0")}T00:00:00Z` })
const ids = (items: { id: string }[]) => items.map((i) => i.id)

describe("nextAnnouncementCursor", () => {
  it("asks for what is older than the last row of a full page", () => {
    expect(nextAnnouncementCursor([page(100)])).toBe(71)
  })

  it("ends on a short or empty page", () => {
    expect(nextAnnouncementCursor([[{ id: 3 }]])).toBeUndefined()
    expect(nextAnnouncementCursor([page(100), []])).toBeUndefined()
  })

  it("ends when an older API repeats the first page", () => {
    expect(nextAnnouncementCursor([page(100), page(100)])).toBeUndefined()
  })
})

describe("mergeFeeds", () => {
  const news = [item("a9", 9), item("a2", 2)]
  const account = [item("n8", 8), item("n5", 5)]

  it("orders by date when both feeds are complete", () => {
    expect(ids(mergeFeeds([{ items: news, hasMore: false }, { items: account, hasMore: false }]))).toEqual(["a9", "n8", "n5", "a2"])
  })

  it("holds back what is older than the oldest loaded item of a feed with more", () => {
    expect(ids(mergeFeeds([{ items: news, hasMore: false }, { items: account, hasMore: true }]))).toEqual(["a9", "n8", "n5"])
  })

  it("uses the newest of the two limits", () => {
    expect(ids(mergeFeeds([{ items: news, hasMore: true }, { items: [item("n1", 1)], hasMore: true }]))).toEqual(["a9", "a2"])
  })

  it("lists an item once", () => {
    expect(ids(mergeFeeds([{ items: [...news, item("a9", 9)], hasMore: false }]))).toEqual(["a9", "a2"])
  })
})
