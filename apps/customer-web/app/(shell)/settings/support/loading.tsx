import { Skeleton } from "@workspace/ui/components/skeleton"

import { CaseListSkeleton } from "@/components/skeletons/case-list-skeleton"

export default function SupportListLoading() {
  return (
    <div className="flex flex-1 flex-col gap-6 pb-20">
      <Skeleton className="h-32 w-full rounded-lg" />

      <CaseListSkeleton rows={3} />
    </div>
  )
}
