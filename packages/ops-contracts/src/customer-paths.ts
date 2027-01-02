import type { AdvertiserActivityKind, AdvertiserActivitySort } from "./advertiser-activity"
import type { WalletTransactionKind } from "./analytics"

/**
 * Query strings for the advertiser API, shared by customer-web and customer-mobile so a filter
 * can't mean one thing on the web and another on the phone.
 */

/** Either a preset (`range`) or a custom pair, exactly as the API takes them. */
export type RangeParams = { range?: string; from?: string; to?: string }

export function rangeQuery(range: RangeParams): URLSearchParams {
  const query = new URLSearchParams()
  if (range.from && range.to) {
    query.set("from", range.from)
    query.set("to", range.to)
  } else if (range.range) {
    query.set("range", range.range)
  }
  return query
}

export type TransactionParams = {
  range: RangeParams
  kind?: WalletTransactionKind
  q?: string
  sort?: string
  page?: number
}

export function transactionsPath(params: TransactionParams, csv = false): string {
  const query = rangeQuery(params.range)
  if (params.kind) query.set("kind", params.kind)
  if (params.q) query.set("q", params.q)
  if (params.sort) query.set("sort", params.sort)
  if (params.page && params.page > 1 && !csv) query.set("page", String(params.page))
  if (csv) query.set("format", "csv")
  return `/v1/customer/finance/transactions?${query}`
}

export type ActivityParams = {
  range?: RangeParams
  kind?: AdvertiserActivityKind
  q?: string
  sort?: AdvertiserActivitySort
  cursor?: string
}

export function activityPath(params: ActivityParams): string {
  const query = rangeQuery(params.range ?? {})
  for (const key of ["kind", "q", "sort", "cursor"] as const) if (params[key]) query.set(key, params[key])
  return `/v1/customer/org/activity?${query}`
}

/** Report filters as they travel in the URL: strings, each optional. */
export type ReportFilterParams = {
  campaign?: string
  market?: string
  format?: string
  daypart?: string
}

export type ReportRoute = "overview" | "delivery" | "audience" | "spend" | "campaigns" | `campaigns/${number}` | `campaigns/${number}/pdf`

/** `csv` swaps the JSON body for a download; the API uses `export=csv` because `format` is a filter. */
export function reportPath(
  route: ReportRoute,
  range: RangeParams,
  filters: ReportFilterParams = {},
  csv = false
): string {
  const query = rangeQuery(range)
  for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value)
  if (csv) query.set("export", "csv")
  return `/v1/customer/reports/${route}?${query}`
}

export type MediaFilter = "all" | "starred" | "image" | "video" | "used" | "unused"

export type MediaSort = "newest" | "name" | "size"

export type MediaListParams = {
  page: number
  search: string
  filter: MediaFilter
  sort: MediaSort
  /** Null lists every file, in a folder or not. */
  folderId: number | null
}

const MEDIA_PAGE_SIZE = 24

/** `base` is the advertiser library unless ops asks for its own. */
export function mediaListPath(params: MediaListParams, base = "/v1/customer/media"): string {
  const query = new URLSearchParams({ page: String(params.page), pageSize: String(MEDIA_PAGE_SIZE) })
  if (params.search) query.set("search", params.search)
  if (params.filter === "image" || params.filter === "video") query.set("type", params.filter)
  if (params.filter === "used" || params.filter === "unused") query.set("usage", params.filter)
  if (params.filter === "starred") query.set("starred", "true")
  if (params.sort !== "newest") query.set("sort", params.sort)
  if (params.folderId != null) query.set("folder", String(params.folderId))
  return `${base}?${query}`
}
