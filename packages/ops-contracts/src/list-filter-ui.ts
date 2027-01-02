import { OPS_CREATIVE_CHANGE_LABELS } from "./creative-changes"
import { AUDIT_ENTITY_TYPES } from "./enums"
import { auditEntityLabel, formatLabel } from "./format"
import { OPS_LISTS, type ListFilters, type OpsListKey } from "./ops-lists"
import type { SavedViewDto } from "./saved-views"

/** What a filter is called, and its "no filter" choice. The same on ops web and the phone. */
const FILTERS: Record<string, { name: string; all: string }> = {
  status: { name: "Status", all: "All statuses" },
  budget: { name: "Budget", all: "All budgets" },
  city: { name: "City", all: "All cities" },
  vehicleType: { name: "Vehicle", all: "All vehicles" },
  market: { name: "Area", all: "All areas" },
  period: { name: "Submitted", all: "Submitted any time" },
  artworkChange: { name: "Artwork", all: "All artwork" },
  sort: { name: "Order", all: "Newest first" },
  type: { name: "Type", all: "All types" },
  severity: { name: "Severity", all: "All severities" },
  category: { name: "Category", all: "All categories" },
  entity_type: { name: "Entity", all: "All entities" },
  action: { name: "Action", all: "All actions" },
  app: { name: "App", all: "All apps" },
  actor_email: { name: "Actor", all: "" },
  assignedToClerkId: { name: "Assigned to one person", all: "" },
}
const VALUES: Record<string, string> = {
  "period:7d": "Last 7 days",
  "period:30d": "Last 30 days",
  "period:this_month": "This month",
  "artworkChange:pending": OPS_CREATIVE_CHANGE_LABELS.pending,
  "artworkChange:approved": OPS_CREATIVE_CHANGE_LABELS.approved,
  "sort:oldest": "Longest wait first",
  ...Object.fromEntries(AUDIT_ENTITY_TYPES.map((type) => [`entity_type:${type}`, auditEntityLabel(type)])),
}
/** Offered only when already chosen: the usual list leaves these out on purpose. */
const QUIET: Partial<Record<OpsListKey, string[]>> = { driver_applications: ["draft", "deleted"] }

export const filterLabels = (name: string): { name: string; all: string } => FILTERS[name] ?? { name: formatLabel(name), all: "All" }
export const filterValueLabel = (name: string, value: string): string => VALUES[`${name}:${value}`] ?? formatLabel(value)

/** The choices to offer for a filter. None for one that takes free text, such as a person. */
export function filterOptions(list: OpsListKey, name: string, chosen: string | undefined): { value: string; label: string }[] {
  return (OPS_LISTS[list].filters[name] ?? [])
    .filter((value) => value === chosen || !QUIET[list]?.includes(value))
    .map((value) => ({ value, label: filterValueLabel(name, value) }))
}

/** The order of an export of everything, which the list's own sorting doesn't change. */
export const exportOrder = (filters: ListFilters): string => (filters.sort === "oldest" ? VALUES["sort:oldest"]! : FILTERS.sort!.all)

export const sameFilters = (a: ListFilters, b: ListFilters): boolean =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([name, value]) => b[name] === value)

/** Two pages can share a list key (customers and drivers): each shows its own views. */
export const viewsFor = (views: SavedViewDto[], fixed: ListFilters): SavedViewDto[] =>
  views.filter((view) => Object.entries(fixed).every(([name, value]) => view.query[name] === value))

/** Said whenever a filter was left out: a list with fewer filters than asked for must not pass for the one asked for. */
export function droppedFiltersNote(dropped: readonly string[]): string | null {
  if (dropped.length === 0) return null
  const one = dropped.length === 1
  return `This list no longer has ${one ? "one of the filters" : "some of the filters"} you opened it with: ${dropped
    .map((name) => filterLabels(name).name)
    .join(", ")}. ${one ? "It was" : "They were"} left out, so you may see more rows than you expect.`
}
