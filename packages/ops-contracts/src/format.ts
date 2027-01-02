import { nairobiDay } from "./analytics"

export function formatLabel(value: string | null | undefined): string {
  if (!value) return "—"
  // Some actions in Activity are stored as `billing_document.created`. Other dots, as in an address, stay.
  return value.replace(/^billing_document\./, "billing document ").replace(/(\d)_(?=\d)/g, "$1–").replace(/_/g, " ")
}

/** A kind of record in Activity, where its stored name doesn't say enough. */
const AUDIT_ENTITY_LABELS: Partial<Record<string, string>> = {
  audit_event: "activity list",
  platform_user: "users list",
  area_capacity: "area space",
  advertiser_admin_request: "request to become admin",
}
export const auditEntityLabel = (type: string): string => AUDIT_ENTITY_LABELS[type] ?? formatLabel(type)

export function formatDate(value: Date | string | null | undefined): string {
  if (!value) return "—"
  const d = typeof value === "string" ? new Date(value) : value
  // Nairobi's day wherever this runs: the servers are on UTC.
  return d.toLocaleDateString("en-KE", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "short",
    day: "numeric",
  })
}

export function formatDateTime(value: Date | string | null | undefined): string {
  if (!value) return "—"
  const d = typeof value === "string" ? new Date(value) : value
  return d.toLocaleString("en-KE", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

/** Compact relative time for list rows (phone triage). Falls back to a short date. */
export function formatRelativeTime(
  value: Date | string | null | undefined,
  now: Date = new Date(),
): string {
  if (!value) return "—"
  const d = typeof value === "string" ? new Date(value) : value
  if (Number.isNaN(d.getTime())) return "—"

  const diffMs = now.getTime() - d.getTime()
  const future = diffMs < 0
  const absMs = Math.abs(diffMs)
  const minute = 60_000
  const hour = 60 * minute
  const day = 24 * hour

  if (absMs < minute) return "Just now"
  if (absMs < hour) {
    const mins = Math.floor(absMs / minute)
    return future ? `In ${mins}m` : `${mins}m ago`
  }
  if (absMs < day) {
    const hours = Math.floor(absMs / hour)
    return future ? `In ${hours}h` : `${hours}h ago`
  }
  if (absMs < 7 * day) {
    const days = Math.floor(absMs / day)
    if (days === 1 && !future) return "Yesterday"
    return future ? `In ${days}d` : `${days}d ago`
  }

  return formatDate(d)
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B"
  const k = 1024
  const sizes = ["B", "KB", "MB", "GB"]
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${Number.parseFloat((bytes / k ** i).toFixed(1))} ${sizes[i]}`
}

/** Whole shillings: `formatKes(1200)` -> `"KES 1,200"`. */
export function formatKes(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—"
  const rounded = Math.round(value)
  const amount = Math.abs(rounded).toLocaleString("en-KE", { maximumFractionDigits: 0 })
  return `${rounded < 0 ? "-" : ""}KES ${amount}`
}

/** `formatCompact(1200000)` -> `"1.2M"`. */
export function formatCompact(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—"
  return new Intl.NumberFormat("en", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value)
}

export function toCsv(rows: Record<string, unknown>[], columns: string[]): string {
  const escape = (v: unknown) => {
    let s = v == null ? "" : String(v)
    // Excel runs a cell that starts like a formula, and names and notes are typed by anyone.
    // Signed amounts and phone numbers (+254 712 345 678) can't do anything, so they stay as typed.
    if (/^[=+\-@\t\r\n]/.test(s) && !/^[+-]?\d[\d ]*(\.\d+)?$/.test(s)) s = `'${s}`
    if (/[",\r\n]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`
    }
    return s
  }
  const header = columns.join(",")
  const body = rows.map((row) => columns.map((c) => escape(row[c])).join(","))
  return [header, ...body].join("\n")
}

export function truncate(str: string | null | undefined, len = 60): string {
  if (!str) return "—"
  return str.length > len ? `${str.slice(0, len)}…` : str
}

export function paginatedResponse<T>(
  items: T[],
  total: number,
  page: number,
  pageSize: number,
) {
  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.ceil(total / pageSize),
  }
}

export function parseId(raw: string): number | null {
  const id = Number.parseInt(raw, 10)
  return Number.isFinite(id) && id > 0 ? id : null
}

export function buildListQueryParams(
  params: Record<string, string | number | undefined | null>,
): URLSearchParams {
  const searchParams = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue
    searchParams.set(key, String(value))
  }
  return searchParams
}

/**
 * Turns arbitrary user text into a filename-safe slug.
 *
 * Restricted to `[a-z0-9-]` on purpose. Beyond looking tidy, that is what makes
 * the result safe to interpolate into a `Content-Disposition` header: a
 * campaign named `foo"; drop.pdf` or one containing a newline cannot break out
 * of the quoted filename, because none of those characters survive.
 *
 * Diacritics are folded (Nairóbi -> nairobi) so a name still reads correctly
 * after stripping. Returns "" when nothing survives — e.g. a name that is
 * entirely emoji or non-Latin script — and callers omit the segment.
 */
export function slugifyForFilename(value: string | null | undefined, maxLength = 60): string {
  if (!value) return ""
  return value
    .normalize("NFKD")
    // Combining marks left behind by NFKD — strip so "é" becomes "e", not "e´".
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "")
}

/**
 * Builds a download filename that a person can recognise in their Downloads
 * folder a week later.
 *
 * `exportFileName("proof of play", "Nairobi Launch", "pdf")`
 *   -> `proof-of-play-nairobi-launch-2026-09-06.pdf`
 *
 * The date is always appended: without it every export of the same campaign
 * collides and the browser silently renames to "(1)", "(2)", which is worse
 * than useless when the files are evidence of delivery.
 *
 * `subject` is optional so list-level exports ("all drivers") can use the same
 * helper and simply come out as `drivers-2026-09-06.csv`.
 */
export function exportFileName(
  kind: string,
  subject: string | null | undefined,
  extension: string,
  date: Date = new Date(),
): string {
  const parts = [slugifyForFilename(kind), slugifyForFilename(subject)].filter(Boolean)
  // Nairobi's date wherever this runs: the API names files too, and its servers are on UTC, which is
  // still yesterday at 01:00 EAT.
  return `${[...parts, nairobiDay(date)].join("-")}.${extension.replace(/^\.+/, "")}`
}
