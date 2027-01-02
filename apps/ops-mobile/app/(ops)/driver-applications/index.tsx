import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query"
import { Notice, TourTarget } from "@workspace/mobile-ui"
import { formatLabel, formatRelativeTime } from "@workspace/ops-contracts"
import { useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"

import { FilteredExportButton } from "@/components/app/export-button"
import { ListFilterBar } from "@/components/app/list-filter-bar"
import { ListRow } from "@/components/app/list-row"
import { pagedSource, RecordList } from "@/components/app/record-list"
import { SelectionBar } from "@/components/app/selection-bar"
import { SkeletonListRows } from "@/components/app/skeleton"
import type { StatusChipVariant } from "@/components/app/status-chip"
import { SearchBox } from "@/components/ui/search-box"
import { useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { useListView } from "@/lib/use-list-view"
import { useNeedsYou } from "@/lib/use-needs-you"
import { useSelection } from "@/lib/use-selection"

const STATUS_VARIANTS: Record<string, StatusChipVariant> = {
  submitted: "progress",
  approved: "success",
  rejected: "muted",
  changes_requested: "attention",
}

const OPENS_ON = { status: "submitted" }
/** A search looks through everyone, whichever status was open. */
const WIDE = ["status"]
const CHIPS = { status: ["submitted", "changes_requested", "approved", "rejected"] }

/** Drivers who finished signing up. Opens on the ones waiting for a decision. */
export default function DriverApplicationsScreen() {
  usePageHeader("Driver applications")
  const router = useRouter()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const list = useListView("driver_applications", { start: OPENS_ON, wide: WIDE })
  const { search } = list
  const waiting = useNeedsYou().count("applications")
  const status = list.filters.status ?? null
  const selection = useSelection(list.rowsKey)
  const [result, setResult] = useState<{ text: string; ok: boolean } | null>(null)
  const query = useInfiniteQuery({
    queryKey: ["driver-applications", "list", list.filters],
    queryFn: ({ pageParam }) => client.driverApplications.list({ page: pageParam, ...list.filters }),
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
              <FilteredExportButton list={list} listKey="driver_applications" rows={source.items} total={query.data?.pages[0]?.total} selectedIds={selection.ids} />
            </SearchBox>
            <TourTarget id="applications-status" style={{ gap: 10 }}>
              <ListFilterBar
                list={list}
                lead={{
                  label: "Status",
                  options: [
                    { value: "submitted", label: waiting > 0 ? `To review · ${waiting}` : "To review" },
                    { value: "changes_requested", label: "Changes requested" },
                    { value: "approved", label: "Approved" },
                    { value: "rejected", label: "Rejected" },
                  ],
                  value: status,
                  onChange: (next) => list.change({ search: null, status: next }),
                }}
                chips={CHIPS}
              />
            </TourTarget>
            {result ? <Notice tone={result.ok ? "good" : "review"} title={result.text} onPress={() => setResult(null)} /> : null}
          </>
        }
        empty={
          list.filters.search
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
