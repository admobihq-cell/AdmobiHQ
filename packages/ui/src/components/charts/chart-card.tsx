"use client"

import * as React from "react"
import { ChartColumn, Table2 } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { EmptyPlot, type EmptyPlotShape } from "@workspace/ui/components/charts/empty-plot"
import { cn } from "@workspace/ui/lib/utils"
import { Money } from "@workspace/ui/components/private-amounts"

export type ChartTableData = {
  columns: string[]
  rows: (string | number | null)[][]
}

/**
 * Wraps every chart. Owns the title and description, the empty state, and the chart / table
 * toggle that gives screen-reader and keyboard users the same numbers as a table.
 * Empty is not broken: pass `isEmpty` and the message from the spec instead of a blank plot.
 */
export function ChartCard({
  title,
  description,
  action,
  isEmpty,
  emptyMessage,
  emptyHint,
  emptyShape,
  emptyAction,
  table,
  takeaway,
  className,
  children,
}: {
  title: React.ReactNode
  description?: React.ReactNode
  action?: React.ReactNode
  /** The one-sentence answer the chart gives, in plain words ("Most plays ran on Fridays").
   * Shown above the chart so nobody has to decode the plot to get the point. */
  takeaway?: React.ReactNode
  isEmpty: boolean
  emptyMessage: React.ReactNode
  /** What to do about it, e.g. "Try a wider date range." Leave out when there's nothing to do. */
  emptyHint?: React.ReactNode
  /** Which chart the empty plot sketches; defaults to columns. */
  emptyShape?: EmptyPlotShape
  emptyAction?: React.ReactNode
  table?: ChartTableData
  className?: string
  children: React.ReactNode
}) {
  const [view, setView] = React.useState<"chart" | "table">("chart")
  const showTable = view === "table" && table !== undefined && !isEmpty

  return (
    <Card className={cn("shadow-xs transition-shadow duration-200 hover:shadow-sm", className)}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
        {action || (table && !isEmpty) ? (
          <CardAction className="flex items-center gap-2">
            {action}
            {table && !isEmpty ? (
              <div role="group" aria-label="Chart view" className="flex items-center rounded-lg border p-0.5">
                <Button
                  variant={view === "chart" ? "secondary" : "ghost"}
                  size="icon-xs"
                  aria-label="Show chart"
                  aria-pressed={view === "chart"}
                  onClick={() => setView("chart")}
                >
                  <ChartColumn />
                </Button>
                <Button
                  variant={view === "table" ? "secondary" : "ghost"}
                  size="icon-xs"
                  aria-label="Show table"
                  aria-pressed={view === "table"}
                  onClick={() => setView("table")}
                >
                  <Table2 />
                </Button>
              </div>
            ) : null}
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {takeaway && !isEmpty ? <p className="text-sm font-medium text-pretty"><Money>{takeaway}</Money></p> : null}
        {isEmpty ? (
          <EmptyPlot message={emptyMessage} hint={emptyHint} shape={emptyShape} action={emptyAction} />
        ) : showTable ? (
          <div className="max-h-80 overflow-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  {table.columns.map((column, index) => (
                    <TableHead key={column} className={cn("px-3 text-xs text-muted-foreground", index > 0 && "text-right")}>
                      {column}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {table.rows.map((row, rowIndex) => (
                  <TableRow key={rowIndex}>
                    {row.map((cell, cellIndex) => (
                      <TableCell key={cellIndex} className={cn("px-3 py-1.5", cellIndex > 0 && "text-right tabular-nums")}>
                        {typeof cell === "number" && table.columns[cellIndex]?.includes("KES") ? <Money plain>{cell}</Money> : (cell ?? "—")}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          children
        )}
      </CardContent>
    </Card>
  )
}
