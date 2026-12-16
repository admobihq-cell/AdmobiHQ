import type { StatusTone } from "@workspace/ui/components/dashboard/status-pill"
import { cn } from "@workspace/ui/lib/utils"

const FILL: Record<StatusTone, string> = {
  good: "bg-green-600 dark:bg-green-400",
  warning: "bg-amber-500",
  serious: "bg-destructive",
  neutral: "bg-foreground/70",
}

/** A thin track for one fraction. `value` is 0–1 and clamped; `label` names it for screen readers. */
export function ProgressBar({
  value,
  tone = "neutral",
  label,
  className,
}: {
  value: number
  tone?: StatusTone
  label: string
  className?: string
}) {
  const percent = Number.isFinite(value) ? Math.min(100, Math.max(0, value * 100)) : 0
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
      className={cn("h-1.5 overflow-hidden rounded-full bg-muted", className)}
    >
      <div className={cn("h-full rounded-full", FILL[tone])} style={{ width: `${percent}%` }} />
    </div>
  )
}
