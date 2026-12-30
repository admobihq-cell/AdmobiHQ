import Link from "next/link"
import { isPauseOverdue, PAUSE_COPY, type PauseDto } from "@workspace/ops-contracts"

import { AlertStrip } from "@workspace/ui/components/dashboard/notes"

import { formatWhen } from "@/lib/format-when"

/** On every console page while something is paused, so a pause can't be forgotten. */
export function PauseStrip({ pauses, canManage }: { pauses: PauseDto[]; canManage: boolean }) {
  return pauses.map((pause) => {
    const overdue = isPauseOverdue(pause)
    const label = PAUSE_COPY[pause.key].label
    return (
      <AlertStrip
        key={pause.key}
        className={overdue ? "border-destructive/40 bg-destructive/5" : "border-amber-500/40 bg-amber-500/5"}
        title={overdue ? `${label}: still paused. Should it be running again?` : `${label}: paused`}
        body={`${pause.reason ?? "No reason given"} · ${pause.changed_by_email ?? "Unknown"}${
          pause.changed_at ? `, ${formatWhen(new Date(pause.changed_at))}` : ""
        }`}
        action={
          canManage ? (
            <Link href="/settings/pauses" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
              Pause switches
            </Link>
          ) : null
        }
      />
    )
  })
}
