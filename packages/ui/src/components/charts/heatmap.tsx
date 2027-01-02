"use client"

import { HoverTip, defaultFormat } from "@workspace/ui/components/charts/shared"
import { cn } from "@workspace/ui/lib/utils"
import { useMoneyFormatter } from "@workspace/ui/components/private-amounts"

export type HeatmapCell = { row: string; column: string; value: number | null }

/**
 * A generic row × column grid in one hue. Every cell prints its value, so shade is a hint and
 * never the only encoding. CSS grid rather than Recharts; scrolls inside its own box on a phone.
 */
export function Heatmap({
  rows,
  columns,
  columnHints,
  cells,
  valueFormatter: formatValue = defaultFormat,
  className,
}: {
  rows: string[]
  columns: string[]
  /** A second line under each column heading, such as the hours it covers. */
  columnHints?: string[]
  cells: HeatmapCell[]
  valueFormatter?: (value: number) => string
  className?: string
}) {
  const valueFormatter = useMoneyFormatter(formatValue)
  const lookup = new Map(cells.map((cell) => [`${cell.row}\u0000${cell.column}`, cell.value]))
  const max = Math.max(0, ...cells.map((cell) => cell.value ?? 0))

  return (
    <div className={cn("overflow-x-auto", className)}>
      <div
        role="table"
        aria-label="Heatmap"
        className="grid gap-1 text-xs"
        style={{ gridTemplateColumns: `minmax(4.5rem, auto) repeat(${columns.length}, minmax(3rem, 1fr))` }}
      >
        <div role="row" className="contents">
          {/* The outer span holds the corner: a bare sr-only one leaves the grid and shifts every row label. */}
          <span role="columnheader">
            <span className="sr-only">Row</span>
          </span>
          {columns.map((column, i) => (
            <span key={column} role="columnheader" className="px-1 pb-1 text-center font-medium">
              {column}
              {columnHints ? <span className="block font-normal text-muted-foreground">{columnHints[i]}</span> : null}
            </span>
          ))}
        </div>
        {rows.map((row) => (
          <div key={row} role="row" className="contents">
            <span role="rowheader" className="flex items-center pr-2 text-sm font-medium">
              {row}
            </span>
            {columns.map((column) => {
              const value = lookup.get(`${row}\u0000${column}`) ?? null
              const intensity = value !== null && max > 0 ? Math.max(6, Math.round((value / max) * 70)) : 0
              return (
                <HoverTip key={column} tip={`${row} · ${column}: ${value === null ? "no data" : valueFormatter(value)}`}>
                  <span
                    role="cell"
                    tabIndex={0}
                    className="flex h-11 items-center justify-center rounded-md tabular-nums outline-none transition-shadow hover:ring-2 hover:ring-foreground/60 focus-visible:ring-2 focus-visible:ring-ring"
                    style={{
                      background: intensity
                        ? `color-mix(in oklch, var(--chart-1) ${intensity}%, transparent)`
                        : "var(--chart-track)",
                    }}
                  >
                    {value === null ? "—" : valueFormatter(value)}
                  </span>
                </HoverTip>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
