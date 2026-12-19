"use client"

import * as React from "react"
import { ChevronLeft, ChevronRight, ChevronsLeft } from "lucide-react"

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
  /**
   * A column waiting on someone: open whenever it has items. A fold by hand lasts only
   * until its count changes, and nothing about it is remembered across reloads.
   */
  attention?: boolean
  /** What an empty column says, in place of the board's `emptyLabel`. */
  empty?: React.ReactNode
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
// Open columns give up width before the row scrolls.
const COLUMN = `flex w-[300px] min-w-60 shrink flex-col gap-2 rounded-lg bg-muted/60 p-2 ${HEIGHT}`
const STRIP = `flex w-12 shrink-0 flex-col items-center gap-3 rounded-lg bg-muted/60 py-3 ${HEIGHT}`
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
 * A hand choice holds even if the column's count changes, and survives reloads when
 * `storageKey` is set (`attention` columns excepted). Columns past either edge get a fade and a scroll button, since the
 * row has no visible scrollbar.
 */
export function KanbanBoard<T>({
  columns,
  getKey,
  renderCard,
  emptyLabel = "Nothing here",
  storageKey,
  "aria-label": ariaLabel,
}: {
  columns: KanbanColumn<T>[]
  getKey: (item: T) => string | number
  renderCard: (item: T) => React.ReactNode
  emptyLabel?: string
  /** localStorage key that remembers which columns were collapsed or expanded by hand. */
  storageKey?: string
  "aria-label": string
}) {
  const [chosen, setChosen] = React.useState<Map<string, boolean>>(new Map())
  const row = React.useRef<HTMLDivElement>(null)
  const [edges, setEdges] = React.useState({ left: false, right: false })

  // Read after mount: the server render has no localStorage.
  React.useEffect(() => {
    if (!storageKey) return
    try {
      const saved = JSON.parse(
        window.localStorage.getItem(storageKey) ?? "{}"
      ) as Record<string, boolean>
      setChosen(new Map(Object.entries(saved)))
    } catch {
      // A corrupt entry just means defaults.
    }
  }, [storageKey])

  const setCollapsed = (id: string, collapsed: boolean) =>
    setChosen((prev) => {
      const next = new Map(prev).set(id, collapsed)
      if (storageKey)
        window.localStorage.setItem(
          storageKey,
          // Keys with a count belong to attention columns, which aren't remembered.
          JSON.stringify(
            Object.fromEntries([...next].filter(([key]) => !key.includes(":")))
          )
        )
      return next
    })

  const measure = React.useCallback(() => {
    const el = row.current
    if (!el) return
    const left = el.scrollLeft > 1
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    setEdges((prev) =>
      prev.left === left && prev.right === right ? prev : { left, right }
    )
  }, [])

  React.useEffect(() => {
    const el = row.current
    if (!el) return
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    for (const child of el.children) observer.observe(child)
    return () => observer.disconnect()
  }, [measure, columns, chosen])

  const scrollBy = (direction: 1 | -1) => {
    const el = row.current
    if (!el) return
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    el.scrollBy({
      left: direction * el.clientWidth * 0.8,
      behavior: reduce ? "auto" : "smooth",
    })
  }

  return (
    <div data-tour-id="board" className="relative">
      <div
        ref={row}
        role="region"
        aria-label={ariaLabel}
        onScroll={measure}
        className={ROW}
      >
        {columns.map((column) => {
          const choice = column.attention
            ? `${column.id}:${column.total}`
            : column.id
          const collapsed =
            chosen.get(choice) ?? column.collapsed ?? column.total === 0

          if (collapsed) {
            return (
              <button
                key={column.id}
                type="button"
                aria-expanded={false}
                aria-label={`${column.label}, ${column.total}. Expand`}
                onClick={() => setCollapsed(choice, false)}
                className={cn(
                  STRIP,
                  "text-sm font-medium transition-colors hover:bg-muted"
                )}
              >
                <span
                  aria-hidden
                  className={cn("size-2 rounded-full", DOT[column.tone])}
                />
                <span className="[writing-mode:vertical-rl]">
                  {column.label}
                </span>
                <CountBadge count={column.total} />
              </button>
            )
          }

          return (
            <section
              key={column.id}
              aria-label={column.label}
              className={COLUMN}
            >
              <header className="flex shrink-0 items-center gap-2 py-0.5 pl-1.5">
                <span
                  aria-hidden
                  className={cn("size-2 rounded-full", DOT[column.tone])}
                />
                <h2 className="text-sm font-semibold">{column.label}</h2>
                <CountBadge count={column.total} />
                <button
                  type="button"
                  aria-expanded
                  aria-label={`Collapse ${column.label}`}
                  onClick={() => setCollapsed(choice, true)}
                  className="ml-auto inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <ChevronsLeft className="size-4" aria-hidden />
                </button>
              </header>
              {column.items.length === 0 ? (
                <p className="px-3 py-10 text-center text-sm text-balance text-muted-foreground">
                  {column.empty ?? emptyLabel}
                </p>
              ) : (
                <ul
                  className={`-m-1 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain p-1 ${NO_BAR}`}
                >
                  {column.items.map((item) => (
                    <li key={getKey(item)}>{renderCard(item)}</li>
                  ))}
                </ul>
              )}
              {column.footer ? (
                <div className="shrink-0">{column.footer}</div>
              ) : null}
            </section>
          )
        })}
      </div>
      <EdgeCue side="left" visible={edges.left} onClick={() => scrollBy(-1)} />
      <EdgeCue side="right" visible={edges.right} onClick={() => scrollBy(1)} />
    </div>
  )
}

/** A fade over the clipped edge plus a button that pages the row that way. */
function EdgeCue({
  side,
  visible,
  onClick,
}: {
  side: "left" | "right"
  visible: boolean
  onClick: () => void
}) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight
  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-y-0 flex w-16 items-center transition-opacity duration-200",
        side === "left"
          ? "left-0 justify-start bg-gradient-to-r"
          : "right-0 justify-end bg-gradient-to-l",
        "from-background to-transparent",
        visible ? "opacity-100" : "opacity-0"
      )}
    >
      <button
        type="button"
        tabIndex={visible ? 0 : -1}
        aria-hidden={!visible}
        aria-label={
          side === "left"
            ? "Scroll to earlier columns"
            : "Scroll to later columns"
        }
        onClick={onClick}
        className={cn(
          "inline-flex size-8 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
          visible && "pointer-events-auto"
        )}
      >
        <Icon className="size-4" aria-hidden />
      </button>
    </div>
  )
}

/**
 * The board while it loads: the same column widths, header and card shape, so nothing jumps.
 * `cards` is how many card bars each column shows; 0 renders a collapsed strip, as an empty
 * column would.
 */
export function KanbanBoardSkeleton({
  cards = [2, 0, 0, 2, 3, 0, 0],
}: {
  cards?: number[]
}) {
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
              <div
                key={j}
                className="shrink-0 space-y-3 rounded-lg border bg-card p-3"
              >
                <div className="space-y-1.5">
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="h-3 w-28" />
                </div>
                <Skeleton className="h-1.5 w-full rounded-full" />
                <div className="flex items-center justify-between">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-5 w-16 rounded-full" />
                </div>
              </div>
            ))}
          </div>
        )
      )}
    </div>
  )
}
