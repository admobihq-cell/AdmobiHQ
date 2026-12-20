import type { StatTile as StatTileData } from "@/lib/case-studies/display"
import { cn } from "@workspace/ui/lib/utils"

/** One headline number. Counted and estimated figures look different on purpose. */
export function StatTile({ tile, size = "sm" }: { tile: StatTileData; size?: "sm" | "lg" }) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-card p-4">
      <p
        className={cn(
          "break-words font-semibold tracking-tight text-foreground tabular-nums",
          size === "lg" ? "text-3xl" : "text-2xl",
        )}
      >
        {tile.value}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-sm text-muted-foreground">{tile.label}</span>
        {tile.badge === "counted" ? (
          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[0.7rem] font-medium text-primary">
            counted
          </span>
        ) : tile.badge === "estimated" ? (
          <span className="rounded-full border border-dashed border-muted-foreground/50 px-2 py-0.5 text-[0.7rem] font-medium text-muted-foreground">
            estimated
          </span>
        ) : null}
      </div>
      {tile.range ? <p className="mt-1 text-xs text-muted-foreground tabular-nums">{tile.range}</p> : null}
    </div>
  )
}
