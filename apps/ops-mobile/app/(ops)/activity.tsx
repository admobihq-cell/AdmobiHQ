import { useInfiniteQuery } from "@tanstack/react-query"
import { Row, SkeletonRows, Text, TourTarget, type as typeScale, useUi } from "@workspace/mobile-ui"
import { formatRelativeTime } from "@workspace/ops-contracts"

import { FilteredExportButton } from "@/components/app/export-button"
import { useOldestFirst } from "@/components/app/filter-menus"
import { ListFilterBar } from "@/components/app/list-filter-bar"
import { pagedSource, RecordList } from "@/components/app/record-list"
import { SearchBox } from "@/components/ui/search-box"
import { activityIcon } from "@/lib/activity-feed"
import { useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { sentence } from "@/lib/sentence"
import { useListView } from "@/lib/use-list-view"

/** Who changed what: staff edits, public forms and announcements. */
export default function ActivityScreen() {
  usePageHeader("Activity")
  const ui = useUi()
  const client = useOpsClient()
  const list = useListView("activity")
  const { search } = list
  const order = useOldestFirst()
  const query = useInfiniteQuery({
    queryKey: ["activity", "list", list.filters, order.sortDir],
    queryFn: ({ pageParam }) => 
      client.audit.list({
        page: pageParam,
        pageSize: 30,
        ...list.filters,
        sortBy: "created_at",
        sortDir: order.sortDir,
      }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  })
  const source = pagedSource(query)
  return (
    <RecordList
      source={source}
      skeleton={<SkeletonRows count={8} end="time" />}
      header={
        <>
          <SearchBox value={search.text} onChange={search.setText} placeholder="Search activity">
            <FilteredExportButton list={list} listKey="activity" rows={source.items} total={query.data?.pages[0]?.total} />
          </SearchBox>
          <TourTarget id="activity-kinds">
            <ListFilterBar list={list}>{order.chip}</ListFilterBar>
          </TourTarget>
        </>
      }
      empty={
        list.filtered
          ? { icon: "search", title: "No matches", detail: "Try other words, or clear the filters." }
          : { icon: "clock", title: "Nothing here yet", detail: "Edits and new sign-ups are recorded here." }
      }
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
