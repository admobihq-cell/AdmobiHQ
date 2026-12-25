import { useInfiniteQuery } from "@tanstack/react-query"
import { SUPPORT_CATEGORIES, SUPPORT_STATUSES, formatDateTime, formatLabel, formatRelativeTime, type SupportCaseDto } from "@workspace/ops-contracts"
import { useRouter } from "expo-router"
import { useState } from "react"

import { ListExportButton } from "@/components/app/export-button"
import { FilterMenus, useOldestFirst } from "@/components/app/filter-menus"
import { ListRow } from "@/components/app/list-row"
import { pagedSource, RecordList } from "@/components/app/record-list"
import type { StatusChipVariant } from "@/components/app/status-chip"
import { SearchBox } from "@/components/ui/search-box"
import type { ExportColumn } from "@/lib/export-list"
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

const toOptions = (keys: readonly string[]) => keys.map((value) => ({ value, label: sentence(value) }))

const EXPORT_COLUMNS: ExportColumn<SupportCaseDto>[] = [
  { header: "Opened", value: (r) => formatDateTime(r.created_at) },
  { header: "Subject", value: (r) => r.subject },
  { header: "Contact", value: (r) => r.contact_name },
  { header: "Email", value: (r) => r.contact_email },
  { header: "Category", value: (r) => formatLabel(r.category) },
  { header: "Priority", value: (r) => formatLabel(r.priority) },
  { header: "Status", value: (r) => formatLabel(r.status) },
  { header: "Assignee", value: (r) => r.assigned_to_email },
]

/** Every support case. The Respond tab has the ones waiting on someone. */
export default function SupportListScreen() {
  usePageHeader("All cases")
  const router = useRouter()
  const client = useOpsClient()
  const search = useSearch()
  const order = useOldestFirst()
  const [status, setStatus] = useState<string | null>(null)
  const [category, setCategory] = useState<string | null>(null)
  const query = useInfiniteQuery({
    queryKey: ["support", "list", status, category, order.sortDir, search.query],
    queryFn: ({ pageParam }) => 
      client.support.list({
        page: pageParam,
        pageSize: 50,
        search: search.query || undefined,
        status: status ?? undefined,
        category: category ?? undefined,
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
            <ListExportButton entity="support" title="Support" columns={EXPORT_COLUMNS} rows={source.items} />
          </SearchBox>
          <FilterMenus
            menus={[
              { label: "Status", options: toOptions(SUPPORT_STATUSES), value: status, onChange: setStatus },
              { label: "Category", options: toOptions(SUPPORT_CATEGORIES), value: category, onChange: setCategory },
            ]}
          >
            {order.chip}
          </FilterMenus>
        </>
      }
      empty={
        search.query || status || category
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
