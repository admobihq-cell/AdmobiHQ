"use client"

import * as React from "react"

import type { StatusTone } from "@workspace/ui/components/dashboard/status-pill"
import { cn } from "@workspace/ui/lib/utils"

export type KanbanColumn<T> = {
  id: string
  label: string
  tone: StatusTone
  /** The true count, which may exceed `items.length` when the caller caps a column. */
  total: number
  items: T[]
  /** Starts as a narrow strip that expands on click. */
  collapsed?: boolean
  footer?: React.ReactNode
}

const DOT: Record<StatusTone, string> = {
  good: "bg-green-500",
  warning: "bg-amber-500",
  serious: "bg-destructive",
  neutral: "bg-muted-foreground/60",
}

function CountBadge({ count }: { count: number }) {
  return (
    <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-md border bg-background px-1.5 text-xs font-medium tabular-nums">
      {count}
    </span>
  )
}

/**
 * Columns of cards, scrolled sideways when they don't fit. Knows nothing about what the
 * cards are: the caller groups items into columns and renders each card. No drag-and-drop;
 * moving between columns is the caller's business (buttons on the card, or derived state).
 */
export function KanbanBoard<T>({
  columns,
  getKey,
  renderCard,
  emptyLabel = "Nothing here",
  "aria-label": ariaLabel,
}: {
  columns: KanbanColumn<T>[]
  getKey: (item: T) => string | number
  renderCard: (item: T) => React.ReactNode
  emptyLabel?: string
  "aria-label": string
}) {
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set())

  return (
    <div role="region" aria-label={ariaLabel} className="flex gap-3 overflow-x-auto pb-2 [contain:inline-size]">
      {columns.map((column) => {
        if (column.collapsed && !expanded.has(column.id)) {
          return (
            <button
              key={column.id}
              type="button"
              aria-expanded={false}
              aria-label={`${column.label}, ${column.total}. Expand`}
              onClick={() => setExpanded((prev) => new Set(prev).add(column.id))}
              className="flex w-12 shrink-0 flex-col items-center gap-3 rounded-xl border bg-muted/40 py-3 text-sm font-medium transition-colors hover:bg-muted"
            >
              <span aria-hidden className={cn("size-2 rounded-full", DOT[column.tone])} />
              <span className="[writing-mode:vertical-rl]">{column.label}</span>
              <CountBadge count={column.total} />
            </button>
          )
        }

        return (
          <section
            key={column.id}
            aria-label={column.label}
            className="flex w-[300px] shrink-0 flex-col gap-2 rounded-xl border bg-muted/40 p-2"
          >
            <header className="flex items-center gap-2 px-1.5 pt-1 pb-0.5">
              <span aria-hidden className={cn("size-2 rounded-full", DOT[column.tone])} />
              <h3 className="text-sm font-semibold">{column.label}</h3>
              <CountBadge count={column.total} />
            </header>
            {column.items.length === 0 ? (
              <p className="px-1.5 py-6 text-center text-xs text-muted-foreground">{emptyLabel}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {column.items.map((item) => (
                  <li key={getKey(item)}>{renderCard(item)}</li>
                ))}
              </ul>
            )}
            {column.footer}
          </section>
        )
      })}
    </div>
  )
}
