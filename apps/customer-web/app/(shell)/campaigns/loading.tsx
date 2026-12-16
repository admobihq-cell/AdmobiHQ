import { Skeleton } from "@workspace/ui/components/skeleton"
import { KanbanBoardSkeleton } from "@workspace/ui/components/dashboard/kanban-board"
import { KpiStripSkeleton } from "@workspace/ui/components/dashboard/dashboard-skeletons"

/** Board is the default layout, so the route loader draws the board; a saved Cards or Table
 * choice is only known after mount, and the view swaps in its own skeleton then. */
export default function CampaignsLoading() {
  return (
    <div className="flex flex-1 flex-col gap-8">
      <div className="flex items-end justify-between gap-4">
        <div className="flex-1 space-y-2">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-9 w-48" />
          <Skeleton className="h-4 w-full max-w-2xl" />
        </div>
        <Skeleton className="hidden h-9 w-[30rem] rounded-md md:block" />
      </div>

      <KpiStripSkeleton variant="cards" cells={3} columns={3} />


      <KanbanBoardSkeleton />
    </div>
  )
}
