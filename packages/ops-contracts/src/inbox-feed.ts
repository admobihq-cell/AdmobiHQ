/** The phone apps' Updates list: two feeds that page separately, shown as one in date order. */

/** What `/v1/{driver,customer}/mobile-announcements` returns at most per call. */
export const ANNOUNCEMENT_PAGE = 30

/**
 * The `?cursor=` for the next older announcements, or undefined at the end. The answer is a plain
 * array, so the end is a short page. A page with nothing new also ends it: an API from before the
 * cursor answers the first page every time.
 */
export function nextAnnouncementCursor(pages: readonly (readonly { id: number }[])[]): number | undefined {
  const last = pages.at(-1)
  if (!last || last.length < ANNOUNCEMENT_PAGE) return undefined
  const seen = new Set(pages.slice(0, -1).flatMap((page) => page.map((row) => row.id)))
  return last.some((row) => !seen.has(row.id)) ? last.at(-1)!.id : undefined
}

type Feed<T> = { items: readonly T[]; hasMore: boolean }

/**
 * One list, newest first, each item once. While a feed still has older pages, anything older than
 * its oldest loaded item is held back: something not yet loaded may belong above it.
 */
export function mergeFeeds<T extends { id: string; createdAt: string }>(feeds: readonly Feed<T>[]): T[] {
  const floor = Math.max(
    ...feeds.map((feed) => (feed.hasMore && feed.items.length ? Math.min(...feed.items.map((i) => Date.parse(i.createdAt))) : -Infinity)),
  )
  const byId = new Map(feeds.flatMap((feed) => feed.items.map((item) => [item.id, item] as const)))
  return [...byId.values()]
    .filter((item) => Date.parse(item.createdAt) >= floor)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
}
