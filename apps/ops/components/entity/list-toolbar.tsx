"use client"

import { useState } from "react"
import { X } from "lucide-react"

import {
  droppedFiltersNote,
  exportOrder,
  filterLabels,
  filterOptions,
  OPS_LISTS,
  type OpsListRow,
  type OpsListKey,
} from "@workspace/ops-contracts"
import { Button } from "@workspace/ui/components/button"

import { SavedViews } from "@/components/entity/saved-views"
import { FilterSelect, TableToolbar } from "@/components/ui/table-toolbar"
import { useOpsClient } from "@/lib/ops-client"
import { exportAllRows, exportListRows, type ExportFormat } from "@/lib/table-export"
import type { ListParams } from "@/lib/use-list-params"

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

  const dropped = droppedFiltersNote(list.dropped)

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
              const { name: label, all } = filterLabels(name)
              if (values) {
                return (
                  <FilterSelect
                    key={name}
                    name={label}
                    value={value}
                    onChange={(next) => list.setFilter(name, next)}
                    options={filterOptions(listKey, name, value)}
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
                order: exportOrder(list.filters),
                onExport: (format) => void exportAll(format),
              }
            : undefined
        }
        actions={actions}
      />
      {dropped ? (
        <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-sm">
          {dropped}
        </p>
      ) : null}
    </div>
  )
}
