import { useInfiniteQuery } from "@tanstack/react-query"
import { Row, SkeletonRows, Text, TourTarget, type as typeScale, useUi } from "@workspace/mobile-ui"
import { formatRelativeTime } from "@workspace/ops-contracts"
import { useState } from "react"

import { FilterChips } from "@/components/app/filter-chips"
import { pagedSource, RecordList } from "@/components/app/record-list"
import { ACTIVITY_KINDS, activityIcon } from "@/lib/activity-feed"
import { useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { sentence } from "@/lib/sentence"

/** Who changed what: staff edits, public forms and announcements. */
export default function ActivityScreen() {
  usePageHeader("Activity")
  const ui = useUi()
  const client = useOpsClient()
  const [kind, setKind] = useState<string | null>(null)
  const query = useInfiniteQuery({
    queryKey: ["activity", "list", kind],
    queryFn: ({ pageParam }) => client.audit.list({ page: pageParam, pageSize: 30, entity_type: kind ?? undefined }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  })
  return (
    <RecordList
      source={pagedSource(query)}
      skeleton={<SkeletonRows count={8} end="time" />}
      header={
        <TourTarget id="activity-kinds">
          <FilterChips options={ACTIVITY_KINDS} selected={kind} onSelect={setKind} embedded />
        </TourTarget>
      }
      empty={{ icon: "clock", title: "Nothing here yet", detail: "Edits and new sign-ups are recorded here." }}
      renderRow={(item) => (
        <Row
          icon={activityIcon(item.entity_type)}
          title={item.summary}
          detail={item.actor_email ?? sentence(item.actor_type)}
          trailing={<Text style={{ ...typeScale.meta, color: ui.muted }}>{formatRelativeTime(item.created_at)}</Text>}
        />
      )}
    />
  )
}
