"use client"

import * as React from "react"
import { ChevronsLeft } from "lucide-react"

import type { StatusTone } from "@workspace/ui/components/dashboard/status-pill"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { cn } from "@workspace/ui/lib/utils"

export type KanbanColumn<T> = {
  id: string
  label: string
  tone: StatusTone
  /** The true count, which may exceed `items.length` when the caller caps a column. */
  total: number
  items: T[]
  /** Start collapsed. Defaults to collapsed when the column is empty. */
  collapsed?: boolean
  footer?: React.ReactNode
}

const DOT: Record<StatusTone, string> = {
  good: "bg-green-500",
  warning: "bg-amber-500",
  serious: "bg-destructive",
  neutral: "bg-muted-foreground/60",
}

// Every column is the same fixed height; its cards scroll inside it, header and footer stay put.
const HEIGHT = "h-[min(70dvh,720px)] min-h-96"
const COLUMN = `flex w-[300px] shrink-0 flex-col gap-2 rounded-xl border bg-muted/40 p-2 ${HEIGHT}`
const STRIP = `flex w-12 shrink-0 flex-col items-center gap-3 rounded-xl border bg-muted/40 py-3 ${HEIGHT}`
// Scrolls without a visible bar (same treatment as DashboardTabs); trackpad, shift+wheel and
// keyboard still scroll it.
const NO_BAR = "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
// contain:inline-size keeps a wide board from widening the page; it scrolls inside itself.
const ROW = `flex gap-3 overflow-x-auto [contain:inline-size] ${NO_BAR}`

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
 *
 * Empty columns start as narrow strips; any column can be collapsed or expanded by hand.
 * A hand choice holds until the page reloads, even if the column's count changes.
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
  const [chosen, setChosen] = React.useState<Map<string, boolean>>(new Map())
  const setCollapsed = (id: string, collapsed: boolean) =>
    setChosen((prev) => new Map(prev).set(id, collapsed))

  return (
    <div role="region" aria-label={ariaLabel} className={ROW}>
      {columns.map((column) => {
        const collapsed = chosen.get(column.id) ?? column.collapsed ?? column.total === 0

        if (collapsed) {
          return (
            <button
              key={column.id}
              type="button"
              aria-expanded={false}
              aria-label={`${column.label}, ${column.total}. Expand`}
              onClick={() => setCollapsed(column.id, false)}
              className={cn(STRIP, "text-sm font-medium transition-colors hover:bg-muted")}
            >
              <span aria-hidden className={cn("size-2 rounded-full", DOT[column.tone])} />
              <span className="[writing-mode:vertical-rl]">{column.label}</span>
              <CountBadge count={column.total} />
            </button>
          )
        }

        return (
          <section key={column.id} aria-label={column.label} className={COLUMN}>
            <header className="flex shrink-0 items-center gap-2 py-0.5 pl-1.5">
              <span aria-hidden className={cn("size-2 rounded-full", DOT[column.tone])} />
              <h3 className="text-sm font-semibold">{column.label}</h3>
              <CountBadge count={column.total} />
              <button
                type="button"
                aria-expanded
                aria-label={`Collapse ${column.label}`}
                onClick={() => setCollapsed(column.id, true)}
                className="ml-auto inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <ChevronsLeft className="size-4" aria-hidden />
              </button>
            </header>
            {column.items.length === 0 ? (
              <p className="px-1.5 py-6 text-center text-xs text-muted-foreground">{emptyLabel}</p>
            ) : (
              <ul className={`-m-1 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain p-1 ${NO_BAR}`}>
                {column.items.map((item) => (
                  <li key={getKey(item)}>{renderCard(item)}</li>
                ))}
              </ul>
            )}
            {column.footer ? <div className="shrink-0">{column.footer}</div> : null}
          </section>
        )
      })}
    </div>
  )
}

/**
 * The board while it loads: the same column widths, header and card shape, so nothing jumps.
 * `cards` is how many card bars each column shows; 0 renders a collapsed strip, as an empty
 * column would.
 */
export function KanbanBoardSkeleton({ cards = [2, 1, 0, 2, 3, 0] }: { cards?: number[] }) {
  return (
    <div role="status" aria-label="Loading board" className={ROW}>
      {cards.map((count, i) =>
        count === 0 ? (
          <div key={i} aria-hidden className={STRIP}>
            <Skeleton className="size-2 rounded-full" />
            <Skeleton className="h-20 w-3" />
            <Skeleton className="h-5 w-5 rounded-md" />
          </div>
        ) : (
          <div key={i} aria-hidden className={cn(COLUMN, "overflow-hidden")}>
            <div className="flex items-center gap-2 py-0.5 pl-1.5">
              <Skeleton className="size-2 rounded-full" />
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-5 w-5 rounded-md" />
              <Skeleton className="ml-auto size-7 rounded-md" />
            </div>
            {Array.from({ length: count }, (_, j) => (
              <div key={j} className="shrink-0 space-y-3 rounded-lg border bg-card p-3">
                <div className="flex items-start justify-between gap-2">
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="h-5 w-16 rounded-md" />
                </div>
                <Skeleton className="h-3 w-28" />
                <Skeleton className="h-1.5 w-full rounded-full" />
                <div className="flex items-center justify-between">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-5 w-16 rounded-full" />
                </div>
              </div>
            ))}
          </div>
        ),
      )}
    </div>
  )
}
