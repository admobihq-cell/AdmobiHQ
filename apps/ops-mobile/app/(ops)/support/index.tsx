import { useInfiniteQuery } from "@tanstack/react-query"
import { formatLabel, formatRelativeTime } from "@workspace/ops-contracts"
import { useRouter } from "expo-router"

import { FilteredExportButton } from "@/components/app/export-button"
import { useOldestFirst } from "@/components/app/filter-menus"
import { ListFilterBar } from "@/components/app/list-filter-bar"
import { ListRow } from "@/components/app/list-row"
import { pagedSource, RecordList } from "@/components/app/record-list"
import type { StatusChipVariant } from "@/components/app/status-chip"
import { SearchBox } from "@/components/ui/search-box"
import { useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { caseFrom } from "@/lib/respond"
import { sentence } from "@/lib/sentence"
import { useListView } from "@/lib/use-list-view"

const STATUS_VARIANT: Record<string, StatusChipVariant> = {
  open: "attention",
  pending: "progress",
  resolved: "success",
  closed: "muted",
}

/** Every support case. The Respond tab has the ones waiting on someone. */
export default function SupportListScreen() {
  usePageHeader("All cases")
  const router = useRouter()
  const client = useOpsClient()
  const list = useListView("support")
  const { search } = list
  const order = useOldestFirst()
  const query = useInfiniteQuery({
    queryKey: ["support", "list", list.filters, order.sortDir],
    queryFn: ({ pageParam }) => 
      client.support.list({
        page: pageParam,
        pageSize: 50,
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
      header={
        <>
          <SearchBox value={search.text} onChange={search.setText} placeholder="Search subject, name or email">
            <FilteredExportButton list={list} listKey="support" rows={source.items} total={query.data?.pages[0]?.total} />
          </SearchBox>
          <ListFilterBar list={list}>{order.chip}</ListFilterBar>
        </>
      }
      empty={
        list.filtered
          ? { icon: "search", title: "No matches", detail: "Try other words, or clear the filters." }
          : { icon: "message-circle", title: "No cases yet", detail: "Questions from the website and both apps show up here." }
      }
      renderRow={(item) => (
        <ListRow
          title={item.subject}
          subtitle={caseFrom(item)}
          meta={`#${item.id} · ${sentence(item.category)}`}
          initials={item.contact_name}
          statusLabel={formatLabel(item.status)}
          statusVariant={STATUS_VARIANT[item.status] ?? "muted"}
          time={formatRelativeTime(item.created_at)}
          onPress={() => router.push(`/(ops)/support/${item.id}`)}
          showChevron={false}
        />
      )}
    />
  )
}
