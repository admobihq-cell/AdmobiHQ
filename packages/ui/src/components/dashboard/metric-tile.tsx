import type * as React from "react"

import { cn } from "@workspace/ui/lib/utils"
import { CountUp } from "@workspace/ui/components/dashboard/count-up"
import { Money } from "@workspace/ui/components/private-amounts"

/** A small figure inside a card: label, value, and a note saying what the value means. */
export function MetricTile({
  label,
  value,
  note,
  className,
}: {
  label: React.ReactNode
  value: React.ReactNode
  note?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn("rounded-md border bg-muted/35 px-3 py-2.5", className)}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold whitespace-nowrap tabular-nums"><CountUp value={value} /></p>
      {note ? <p className="text-xs text-muted-foreground"><Money>{note}</Money></p> : null}
    </div>
  )
}
