"use client"

import {
  MEASUREMENT_LEVELS,
  MEASUREMENT_LEVEL_LABELS,
  type MeasurementLevel,
} from "@workspace/ops-contracts"
import { ESTIMATE_NOTES, MEASUREMENT_MEANING } from "@workspace/ops-contracts/report-format"

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@workspace/ui/components/sheet"

/** Plain-language explanation of what each measurement level claims, and what a range means. */
export function HowWeEstimateSheet({
  open,
  onOpenChange,
  level,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  level: MeasurementLevel
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent floating>
        <SheetHeader className="border-b px-5 pt-5 pb-4">
          <SheetTitle className="pr-8">How we estimate</SheetTitle>
          <SheetDescription>
            This page shows {MEASUREMENT_LEVEL_LABELS[level].toLowerCase()}. It never claims more than the data behind it.
          </SheetDescription>
        </SheetHeader>
        <div className="grid min-h-0 flex-1 content-start gap-5 overflow-y-auto px-5 py-5 text-sm">
          <section>
            <h3 className="font-medium">Levels of measurement</h3>
            <dl className="mt-2 grid gap-3">
              {MEASUREMENT_LEVELS.map((l) => (
                <div key={l} className={l === level ? "rounded-md border bg-muted/30 p-3" : "px-3"}>
                  <dt className="font-medium">
                    {MEASUREMENT_LEVEL_LABELS[l]}
                    {l === level ? <span className="ml-2 text-xs font-normal text-muted-foreground">Shown now</span> : null}
                  </dt>
                  <dd className="text-muted-foreground">{MEASUREMENT_MEANING[l]}</dd>
                </div>
              ))}
            </dl>
          </section>
          {ESTIMATE_NOTES.map((note) => (
            <section key={note.title}>
              <h3 className="font-medium">{note.title}</h3>
              <p className="mt-1 text-muted-foreground">{note.body}</p>
            </section>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  )
}
