import { Skeleton } from "@workspace/ui/components/skeleton"
import { KanbanBoardSkeleton } from "@workspace/ui/components/dashboard/kanban-board"
import { KpiStripSkeleton } from "@workspace/ui/components/dashboard/dashboard-skeletons"

/** Board is the default layout, so the route loader draws the board; a saved Cards or Table
 * choice is only known after mount, and the view swaps in its own skeleton then. */
export default function CampaignsLoading() {
  return (
    <div className="flex flex-1 flex-col gap-8">
      <div className="space-y-2">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-4 w-full max-w-2xl" />
      </div>

      <KpiStripSkeleton variant="cards" cells={4} columns={4} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-8 w-20 rounded-lg" />
          ))}
        </div>
        <Skeleton className="h-9 w-56 rounded-lg" />
      </div>

      <KanbanBoardSkeleton />
    </div>
  )
}
