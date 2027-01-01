"use client"

import { ChevronDown, Download, Search, X } from "lucide-react"

import { LIST_EXPORT_MAX_ROWS } from "@workspace/ops-contracts"
import { Button } from "@workspace/ui/components/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { Input } from "@workspace/ui/components/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"

import type { ExportFormat } from "@/lib/table-export"

const FORMATS: { value: ExportFormat; label: string }[] = [
  { value: "xlsx", label: "Excel" },
  { value: "pdf", label: "PDF" },
  { value: "csv", label: "CSV" },
]

/** Export of every row that matches, beside the rows on screen. */
type ExportAll = {
  total: number
  /** The order in the file, which column sorting doesn't change. */
  order: string
  onExport: (format: ExportFormat) => void
}

function ExportMenu({
  label,
  disabled,
  onExport,
  all,
}: {
  label: string
  disabled?: boolean
  onExport: (format: ExportFormat) => void
  all?: ExportAll
}) {
  const count = (n: number) => n.toLocaleString("en-KE")
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" disabled={disabled}>
          <Download data-icon="inline-start" />
          {label}
          <ChevronDown data-icon="inline-end" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={all ? "w-60" : undefined}>
        <DropdownMenuGroup>
          {all ? <DropdownMenuLabel>This page</DropdownMenuLabel> : null}
          {FORMATS.map((format) => (
            <DropdownMenuItem key={format.value} onClick={() => onExport(format.value)}>
              Export as {format.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        {all ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>
                All {count(all.total)} matching
                <span className="block font-normal">{all.order}</span>
              </DropdownMenuLabel>
              {FORMATS.map((format) => {
                const max = LIST_EXPORT_MAX_ROWS[format.value]
                const tooMany = all.total > max
                return (
                  <DropdownMenuItem key={format.value} disabled={tooMany} onClick={() => all.onExport(format.value)}>
                    Export all as {format.label}
                    {tooMany ? <span className="ml-auto text-xs">{count(max)} rows at most</span> : null}
                  </DropdownMenuItem>
                )
              })}
              {all.total > LIST_EXPORT_MAX_ROWS.pdf ? (
                <p className="px-1.5 py-1 text-xs text-muted-foreground">For a smaller file, narrow the filters first.</p>
              ) : null}
            </DropdownMenuGroup>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The one toolbar row every ops list page uses: search, filters, export,
 * then page-specific actions (e.g. "Add"). */
export function TableToolbar({
  search,
  filters,
  onExport,
  exportDisabled,
  exportAll,
  actions,
}: {
  search?: {
    value: string
    onChange: (value: string) => void
    placeholder?: string
  }
  filters?: React.ReactNode
  onExport: (format: ExportFormat) => void
  exportDisabled?: boolean
  exportAll?: ExportAll
  actions?: React.ReactNode
}) {
  return (
    <div data-tour-id="table-toolbar" className="flex flex-wrap items-center gap-2">
      {search ? (
        <div className="relative min-w-[200px] flex-1">
          <Search aria-hidden className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input
            placeholder={search.placeholder ?? "Search…"}
            aria-label={(search.placeholder ?? "Search…").replace("…", "")}
            className="pl-8"
            value={search.value}
            onChange={(e) => search.onChange(e.target.value)}
          />
        </div>
      ) : (
        <div className="flex-1" />
      )}
      <ExportMenu
        label="Export"
        disabled={exportDisabled}
        onExport={onExport}
        all={exportAll}
      />
      {filters}
      {actions}
    </div>
  )
}

/** Shown while rows are selected: count, page-specific bulk actions, export
 * of the selection, and clear. */
export function BulkBar({
  count,
  onExport,
  onClear,
  busy,
  children,
}: {
  count: number
  onExport: (format: ExportFormat) => void
  onClear: () => void
  busy?: boolean
  children?: React.ReactNode
}) {
  if (count === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/50 px-3 py-2">
      <span className="text-sm font-medium">{count} selected</span>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {children}
        <ExportMenu
          label="Export selected"
          disabled={busy}
          onExport={onExport}
        />
        <Button
          variant="ghost"
          size="sm"
          onClick={onClear}
          disabled={busy}
          aria-label="Clear selection"
        >
          <X />
        </Button>
      </div>
    </div>
  )
}

// Radix's Select forbids an item value of "" (reserved to mean "no
// selection"), so "all" needs a sentinel — callers keep "" for "all".
const ALL = "__all__"

export function FilterSelect({
  value,
  onChange,
  options,
  allLabel,
  name,
}: {
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
  allLabel: string
  /** What the filter is, for a screen reader: "Status: won". */
  name?: string
}) {
  return (
    <Select
      value={value || ALL}
      onValueChange={(v) => onChange(v === ALL ? "" : v)}
    >
      <SelectTrigger
        aria-label={name ? `${name}: ${options.find((option) => option.value === value)?.label ?? allLabel}` : undefined}
      >
        <SelectValue placeholder={allLabel} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{allLabel}</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
