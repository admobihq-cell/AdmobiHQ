import { useInfiniteQuery, useQuery } from "@tanstack/react-query"
import { IconButton, Notice } from "@workspace/mobile-ui"
import { formatLabel, formatRelativeTime, sosEmptyText, type SafetyIncidentDto } from "@workspace/ops-contracts"
import { useRouter } from "expo-router"
import { useEffect } from "react"

import { FilteredExportButton } from "@/components/app/export-button"
import { useSort } from "@/components/app/filter-menus"
import { ListFilterBar } from "@/components/app/list-filter-bar"
import { ListRow } from "@/components/app/list-row"
import { pagedSource, RecordList } from "@/components/app/record-list"
import type { StatusChipVariant } from "@/components/app/status-chip"
import { AckClock } from "@/components/safety/ack-clock"
import { SearchBox } from "@/components/ui/search-box"
import { useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { ackFirst, escalatedAt, needsAck } from "@/lib/respond"
import { sentence } from "@/lib/sentence"
import { useListView } from "@/lib/use-list-view"
import { useSelection } from "@/lib/use-selection"

const STATUS_VARIANT: Record<string, StatusChipVariant> = {
  new: "attention",
  acknowledged: "progress",
  in_progress: "progress",
  resolved: "success",
  cancelled: "muted",
}

const SORTS = [
  { label: "Newest first", sortBy: "created_at", sortDir: "desc" },
  { label: "Oldest first", sortBy: "created_at", sortDir: "asc" },
  // By name, and "critical" comes before "high" and "medium".
  { label: "Most serious first", sortBy: "severity", sortDir: "asc" },
  { label: "By status", sortBy: "status", sortDir: "asc" },
] as const

/** Every SOS report, past ones included. The Respond tab has just the live ones. */
export default function SosListScreen() {
  usePageHeader("All incidents")
  const router = useRouter()
  const client = useOpsClient()
  const list = useListView("safety")
  const { search } = list
  const order = useSort(SORTS)
  const selection = useSelection(`${order.sortBy}:${order.sortDir}:${list.rowsKey}`)
  const query = useInfiniteQuery({
    queryKey: ["safety", "list", list.filters, order.sortBy, order.sortDir],
    queryFn: ({ pageParam }) => 
      client.safety.list({
        page: pageParam,
        pageSize: 50,
        ...list.filters,
        sortBy: order.sortBy,
        sortDir: order.sortDir,
      }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    // As on ops web: poll hard while anything is live, back off when it's quiet.
    refetchInterval: (q) =>
      q.state.data?.pages.some((page) => page.items.some((i) => i.status === "new" || i.status === "acknowledged")) ? 15_000 : 60_000,
  })
  const source = pagedSource(query)
  const items = ackFirst(source.items)
  // Filters, a saved view or a later page can leave a new report off the screen, so they are always counted on their own.
  // Same key as `useNeedsYou`, so the bell and this agree.
  const waiting = useQuery({ queryKey: ["safety", "waiting"], queryFn: () => client.safety.list({ status: "new", pageSize: 20 }), refetchInterval: 15_000 })
  const shown = items.filter(needsAck)
  const unseen = Math.max(shown.length, waiting.data?.total ?? 0)
  const first = shown[0] ?? waiting.data?.items[0]
  // As on ops web: when the count finds a report the list doesn't show, the list is read again at once.
  const behind = unseen > shown.length
  const { refetch: refetchList } = query
  const countedAt = waiting.dataUpdatedAt
  useEffect(() => {
    if (behind) void refetchList({ cancelRefetch: false })
  }, [behind, countedAt, refetchList])
  const exportButton = <FilteredExportButton list={list} listKey="safety" rows={items} total={query.data?.pages[0]?.total} selectedIds={selection.ids} />
  return (
    <RecordList
      source={{ ...source, items }}
      selection={selection}
      picked={exportButton}
      header={
        <>
          <SearchBox value={search.text} onChange={search.setText} placeholder="Search driver, phone or report">
            {selection.active ? null : exportButton}
            <IconButton icon="plus" label="Log an SOS for a driver who phoned" tone="ink" size={44} onPress={() => router.push("/(ops)/sos/new")} />
          </SearchBox>
          <ListFilterBar list={list}>{order.chip}</ListFilterBar>
          {unseen > 0 && first ? (
            <Notice
              icon="alert-triangle"
              title={`${unseen} ${unseen === 1 ? "incident" : "incidents"} not acknowledged`}
              detail={behind ? "Some aren't in the list below. Acknowledge, then call the driver." : "Acknowledge it, then call the driver."}
              onPress={() => router.push(`/(ops)/sos/${first.id}`)}
            />
          ) : null}
          {waiting.isError ? (
            <Notice
              icon="alert-triangle"
              title="We couldn't check for new reports"
              detail="There may be some that aren't shown here. Tap to try again."
              onPress={() => void waiting.refetch()}
            />
          ) : null}
        </>
      }
      empty={
        {
          icon: list.filtered ? "search" : unseen > 0 || waiting.isError ? "alert-triangle" : waiting.isPending ? "clock" : "check",
          title: sosEmptyText({ filtered: list.filtered, unacked: unseen, count: waiting.isError ? "failed" : waiting.isPending ? "pending" : "known" }),
        }
      }
      renderRow={(item, selecting) => (
        <ListRow
          title={item.driver_name ?? "Unnamed driver"}
          subtitle={`${sentence(item.type)} · ${formatLabel(item.severity)}`}
          meta={progress(item)}
          initials={item.driver_name ?? "?"}
          statusLabel={formatLabel(item.status)}
          statusVariant={STATUS_VARIANT[item.status] ?? "muted"}
          time={formatRelativeTime(item.created_at)}
          destructive={needsAck(item)}
          onPress={() => (selecting ? selection.toggle(item.id) : router.push(`/(ops)/sos/${item.id}`))}
          onLongPress={() => selection.toggle(item.id)}
          showChevron={false}
        />
      )}
    />
  )
}

/** Where it has got to: still waiting, with the clock running, or when someone took it. */
function progress(incident: SafetyIncidentDto) {
  const rest = [
    incident.acknowledged_at ? `Acknowledged ${formatRelativeTime(incident.acknowledged_at)}` : null,
    escalatedAt(incident),
    incident.logged_by_name ? `Logged by ${incident.logged_by_name}` : null,
  ].filter(Boolean)
  if (!needsAck(incident)) return rest.join(" · ") || undefined
  return (
    <>
      <AckClock incident={incident} />
      {rest.map((text) => ` · ${text}`)}
    </>
  )
}
