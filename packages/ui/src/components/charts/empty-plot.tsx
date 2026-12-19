import type * as React from "react"

import { cn } from "@workspace/ui/lib/utils"

/** The chart family the empty plot sketches, so the card keeps the footprint of what will fill it. */
export type EmptyPlotShape = "columns" | "bars" | "line" | "ring"

const COLUMN_HEIGHTS = [38, 58, 44, 72, 52, 88, 64]
const BAR_WIDTHS = [92, 68, 46, 28]

/** An outline of the chart in the track colour: it says what will appear, and shows no numbers. */
function Sketch({ shape }: { shape: EmptyPlotShape }) {
  if (shape === "ring") {
    return (
      <svg viewBox="0 0 64 64" className="size-16" fill="none">
        <circle cx="32" cy="32" r="24" stroke="var(--chart-track)" strokeWidth="9" />
      </svg>
    )
  }
  if (shape === "line") {
    return (
      <svg viewBox="0 0 200 56" className="h-14 w-full max-w-64" fill="none" preserveAspectRatio="none">
        <path
          d="M2 44 C 28 42, 40 22, 70 28 S 118 50, 142 24 S 182 12, 198 8"
          stroke="var(--chart-track)"
          strokeWidth="3"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        <path d="M0 54.5 H200" stroke="var(--chart-track)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      </svg>
    )
  }
  if (shape === "bars") {
    return (
      <div className="flex w-full max-w-60 flex-col gap-2">
        {BAR_WIDTHS.map((width) => (
          <span key={width} className="h-2.5 rounded-full bg-[var(--chart-track)]" style={{ width: `${width}%` }} />
        ))}
      </div>
    )
  }
  return (
    <div className="flex h-14 items-end gap-2 border-b border-[var(--chart-track)]">
      {COLUMN_HEIGHTS.map((height, index) => (
        <span
          key={index}
          className="w-4 rounded-t-[4px] bg-[var(--chart-track)]"
          style={{ height: `${height}%` }}
        />
      ))}
    </div>
  )
}

/**
 * The inside of a chart card with nothing to plot: the message, an optional hint on what to do
 * about it, and a faint outline of the chart that will appear. No box around it; the card is
 * the container.
 */
export function EmptyPlot({
  message,
  hint,
  action,
  shape = "columns",
  className,
}: {
  message: React.ReactNode
  hint?: React.ReactNode
  action?: React.ReactNode
  shape?: EmptyPlotShape
  className?: string
}) {
  return (
    <div className={cn("flex min-h-48 flex-col items-center justify-center gap-5 px-4 py-6 text-center", className)}>
      <div aria-hidden className="flex w-full justify-center">
        <Sketch shape={shape} />
      </div>
      <div className="flex max-w-sm flex-col items-center gap-1">
        <p className="text-sm font-medium text-balance">{message}</p>
        {hint ? <p className="text-sm text-balance text-muted-foreground">{hint}</p> : null}
        {action ? <div className="mt-2">{action}</div> : null}
      </div>
    </div>
  )
}
