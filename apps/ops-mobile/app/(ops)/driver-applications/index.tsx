import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query"
import { Notice, TourTarget } from "@workspace/mobile-ui"
import { formatDateTime, formatLabel, formatRelativeTime, type DriverApplicationListItemDto } from "@workspace/ops-contracts"
import { useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"

import { ListExportButton } from "@/components/app/export-button"
import { FilterChips } from "@/components/app/filter-chips"
import { ListRow } from "@/components/app/list-row"
import { pagedSource, RecordList } from "@/components/app/record-list"
import { SelectionBar } from "@/components/app/selection-bar"
import { SkeletonListRows } from "@/components/app/skeleton"
import type { StatusChipVariant } from "@/components/app/status-chip"
import { SearchBox } from "@/components/ui/search-box"
import type { ExportColumn } from "@/lib/export-list"
import { useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { useNeedsYou } from "@/lib/use-needs-you"
import { useSearch } from "@/lib/use-search"
import { useSelection } from "@/lib/use-selection"

const STATUS_VARIANTS: Record<string, StatusChipVariant> = {
  submitted: "progress",
  approved: "success",
  rejected: "muted",
  changes_requested: "attention",
}

const EXPORT_COLUMNS: ExportColumn<DriverApplicationListItemDto>[] = [
  { header: "Submitted", value: (r) => formatDateTime(r.submitted_at ?? r.created_at) },
  { header: "Name", value: (r) => r.full_name },
  { header: "Phone", value: (r) => r.phone },
  { header: "City", value: (r) => r.city },
  { header: "Status", value: (r) => formatLabel(r.status) },
]

/** Drivers who finished signing up. Opens on the ones waiting for a decision. */
export default function DriverApplicationsScreen() {
  usePageHeader("Driver applications")
  const router = useRouter()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const search = useSearch()
  const waiting = useNeedsYou().count("applications")
  const [chosen, setChosen] = useState<string | null>("submitted")
  // A search looks through everyone, whichever status was open.
  const status = search.query ? null : chosen
  const selection = useSelection(`${status}:${search.query}`)
  const [result, setResult] = useState<{ text: string; ok: boolean } | null>(null)
  const query = useInfiniteQuery({
    queryKey: ["driver-applications", "list", status, search.query],
    queryFn: ({ pageParam }) => client.driverApplications.list({ page: pageParam, status: status ?? undefined, search: search.query || undefined }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  })
  const source = pagedSource(query)

  return (
    <View style={{ flex: 1 }}>
      {selection.active ? (
        <SelectionBar
          count={selection.ids.size}
          noun="applications"
          onClear={selection.clear}
          onApprove={() => client.driverApplications.bulkReview({ ids: [...selection.ids], decision: "approved" })}
          onReject={(reason) => client.driverApplications.bulkReview({ ids: [...selection.ids], decision: "rejected", reason })}
          onDone={(text, ok) => {
            setResult({ text, ok })
            selection.clear()
            void queryClient.invalidateQueries({ queryKey: ["driver-applications"] })
          }}
        />
      ) : null}
      <RecordList
        source={source}
        selection={selection}
        skeleton={<SkeletonListRows lines={2} />}
        header={
          <>
            <SearchBox value={search.text} onChange={search.setText} placeholder="Search name, phone or city">
              <ListExportButton entity="driver_applications" title="Driver applications" columns={EXPORT_COLUMNS} rows={source.items} selectedIds={selection.ids} />
            </SearchBox>
            <TourTarget id="applications-status">
              <FilterChips
                options={[
                  { key: "submitted", label: waiting > 0 ? `To review · ${waiting}` : "To review" },
                  { key: "changes_requested", label: "Changes requested" },
                  { key: "approved", label: "Approved" },
                  { key: "rejected", label: "Rejected" },
                ]}
                selected={status}
                onSelect={(key) => {
                  search.setText("")
                  setChosen(key)
                }}
                embedded
              />
            </TourTarget>
            {result ? <Notice tone={result.ok ? "good" : "review"} title={result.text} onPress={() => setResult(null)} /> : null}
          </>
        }
        empty={
          search.query
            ? { icon: "search", title: "No matches", detail: "Try the driver's name, phone or city." }
            : status === "submitted"
              ? { icon: "check", title: "Nothing to review", detail: "New driver applications show up here." }
              : { icon: "clipboard", title: "No applications here" }
        }
        renderRow={(item, selecting) => (
          <ListRow
            title={item.full_name ?? "Unnamed driver"}
            subtitle={[item.phone, item.city].filter(Boolean).join(" · ") || undefined}
            initials={item.full_name ?? "?"}
            statusLabel={formatLabel(item.status)}
            statusVariant={STATUS_VARIANTS[item.status] ?? "muted"}
            time={formatRelativeTime(item.submitted_at ?? item.created_at)}
            onPress={() => (selecting ? selection.toggle(item.id) : router.push(`/(ops)/driver-applications/${item.id}`))}
            onLongPress={() => selection.toggle(item.id)}
            showChevron={false}
          />
        )}
      />
    </View>
  )
}
