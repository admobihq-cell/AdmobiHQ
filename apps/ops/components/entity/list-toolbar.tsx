"use client"

import { useState } from "react"
import { X } from "lucide-react"

import {
  AUDIT_ENTITY_TYPES,
  auditEntityLabel,
  OPS_CREATIVE_CHANGE_LABELS,
  OPS_LISTS,
  type OpsListRow,
  type OpsListKey,
} from "@workspace/ops-contracts"
import { Button } from "@workspace/ui/components/button"

import { SavedViews } from "@/components/entity/saved-views"
import { FilterSelect, TableToolbar } from "@/components/ui/table-toolbar"
import { formatLabel } from "@/lib/format"
import { useOpsClient } from "@/lib/ops-client"
import { exportAllRows, exportListRows, type ExportFormat } from "@/lib/table-export"
import type { ListParams } from "@/lib/use-list-params"

/** What a filter is called, and its "no filter" choice. */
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
/** Offered only when already in the address: the usual list leaves these out on purpose. */
const QUIET: Partial<Record<OpsListKey, string[]>> = { driver_applications: ["draft", "deleted"] }

/** Search, a menu per filter, saved views and export, for a list in `OPS_LISTS`. */
export function ListToolbar<K extends OpsListKey>({
  list,
  listKey,
  rows,
  total,
  stale,
  placeholder,
  actions,
  views = true,
}: {
  list: ListParams
  /** Same as `list.key`; gives `rows` its type. */
  listKey: K
  rows: OpsListRow<K>[]
  /** Every row that matches, on all pages. */
  total: number
  /** The rows are still the last filter's, while the new ones load. */
  stale: boolean
  placeholder?: string
  actions?: React.ReactNode
  /** False when the page shows saved views somewhere else. */
  views?: boolean
}) {
  const client = useOpsClient()
  const [exporting, setExporting] = useState(false)
  const choices = Object.entries(OPS_LISTS[listKey].filters).filter(([name]) => name !== "search" && !(name in list.fixed))

  const exportAll = async (format: ExportFormat) => {
    setExporting(true)
    await exportAllRows({ list: listKey, filters: list.filters, format, client })
    setExporting(false)
  }

  return (
    <div className="flex flex-col gap-3">
      <TableToolbar
        search={{ ...list.search, placeholder }}
        filters={
          <>
            {choices.map(([name, values]) => {
              const value = list.filters[name] ?? ""
              const { name: label, all } = FILTERS[name] ?? { name: formatLabel(name), all: "All" }
              if (values) {
                const shown = values.filter((v) => v === value || !QUIET[listKey]?.includes(v))
                return (
                  <FilterSelect
                    key={name}
                    name={label}
                    value={value}
                    onChange={(next) => list.setFilter(name, next)}
                    options={shown.map((v) => ({ value: v, label: VALUES[`${name}:${v}`] ?? formatLabel(v) }))}
                    allLabel={all}
                  />
                )
              }
              // Set by a link or the phone app; no menu could list its values.
              return value ? (
                <Button key={name} variant="secondary" size="sm" className="max-w-full" aria-label={`Remove filter: ${label}`} onClick={() => list.setFilter(name, "")}>
                  <span className="truncate">{name === "actor_email" ? `${label}: ${value}` : label}</span>
                  <X data-icon="inline-end" />
                </Button>
              ) : null
            })}
            {list.filtered ? (
              <Button variant="ghost" size="sm" onClick={list.clearFilters}>
                Clear filters
              </Button>
            ) : null}
            {views ? <SavedViews list={list} /> : null}
          </>
        }
        onExport={(format) => void exportListRows({ list: listKey, filters: list.filters, format, rows, scope: null, client })}
        exportDisabled={stale || exporting || !rows.length}
        exportAll={
          total > rows.length
            ? {
                total,
                order: list.filters.sort === "oldest" ? VALUES["sort:oldest"]! : "Newest first",
                onExport: (format) => void exportAll(format),
              }
            : undefined
        }
        actions={actions}
      />
      {list.dropped.length > 0 ? (
        <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-sm">
          This list no longer has {list.dropped.length === 1 ? "one of the filters" : "some of the filters"} you opened it with:{" "}
          {list.dropped.map((name) => FILTERS[name]?.name ?? formatLabel(name)).join(", ")}. {list.dropped.length === 1 ? "It was" : "They were"}{" "}
          left out, so you may see more rows than you expect.
        </p>
      ) : null}
    </div>
  )
}
