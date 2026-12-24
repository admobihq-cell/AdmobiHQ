import { useInfiniteQuery } from "@tanstack/react-query"
import { SUPPORT_STATUSES, formatLabel, formatRelativeTime } from "@workspace/ops-contracts"
import { useRouter } from "expo-router"
import { useState } from "react"

import { FilterChips } from "@/components/app/filter-chips"
import { ListRow } from "@/components/app/list-row"
import { pagedSource, RecordList } from "@/components/app/record-list"
import type { StatusChipVariant } from "@/components/app/status-chip"
import { SearchBox } from "@/components/ui/search-box"
import { useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { caseFrom } from "@/lib/respond"
import { sentence } from "@/lib/sentence"
import { useSearch } from "@/lib/use-search"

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
  const search = useSearch()
  const [status, setStatus] = useState<string | null>(null)
  const query = useInfiniteQuery({
    queryKey: ["support", "list", status, search.query],
    queryFn: ({ pageParam }) => client.support.list({ page: pageParam, pageSize: 50, search: search.query || undefined, status: status ?? undefined }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  })
  return (
    <RecordList
      source={pagedSource(query)}
      header={
        <>
          <SearchBox value={search.text} onChange={search.setText} placeholder="Search subject, name or email" />
          <FilterChips options={SUPPORT_STATUSES.map((key) => ({ key, label: formatLabel(key) }))} selected={status} onSelect={setStatus} embedded />
        </>
      }
      empty={
        search.query || status
          ? { icon: "search", title: "No matches", detail: "Try other words, or clear the filter." }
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
