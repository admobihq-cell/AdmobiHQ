import { useInfiniteQuery } from "@tanstack/react-query"
import { IconButton, Notice } from "@workspace/mobile-ui"
import { SAFETY_INCIDENT_STATUSES, SAFETY_INCIDENT_TYPES, formatDateTime, formatLabel, formatRelativeTime, type SafetyIncidentDto } from "@workspace/ops-contracts"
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
import { ackFirst, escalatedAt, escalationNotes, needsAck } from "@/lib/respond"
import { sentence } from "@/lib/sentence"
import { useSearch } from "@/lib/use-search"

const STATUS_VARIANT: Record<string, StatusChipVariant> = {
  new: "attention",
  acknowledged: "progress",
  in_progress: "progress",
  resolved: "success",
  cancelled: "muted",
}

const toOptions = (keys: readonly string[]) => keys.map((value) => ({ value, label: sentence(value) }))

const EXPORT_COLUMNS: ExportColumn<SafetyIncidentDto>[] = [
  { header: "Reported", value: (r) => formatDateTime(r.created_at) },
  { header: "Driver", value: (r) => r.driver_name },
  { header: "Phone", value: (r) => r.driver_phone },
  { header: "Type", value: (r) => formatLabel(r.type) },
  { header: "Severity", value: (r) => formatLabel(r.severity) },
  { header: "Status", value: (r) => formatLabel(r.status) },
  { header: "Description", value: (r) => r.description },
  { header: "Place given", value: (r) => r.reported_place ?? null },
  { header: "Logged by", value: (r) => r.logged_by_name ?? null },
  { header: "Escalated", value: (r) => escalationNotes(r).join(" · ") || null },
]

/** Every SOS report, past ones included. The Respond tab has just the live ones. */
export default function SosListScreen() {
  usePageHeader("All incidents")
  const router = useRouter()
  const client = useOpsClient()
  const search = useSearch()
  const order = useOldestFirst()
  const [status, setStatus] = useState<string | null>(null)
  const [type, setType] = useState<string | null>(null)
  const query = useInfiniteQuery({
    queryKey: ["safety", "list", status, type, order.sortDir, search.query],
    queryFn: ({ pageParam }) => 
      client.safety.list({
        page: pageParam,
        pageSize: 50,
        search: search.query || undefined,
        status: status ?? undefined,
        type: type ?? undefined,
        sortBy: "created_at",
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
  const unseen = items.filter(needsAck)
  return (
    <RecordList
      source={{ ...source, items }}
      header={
        <>
          <SearchBox value={search.text} onChange={search.setText} placeholder="Search driver, phone or report">
            <ListExportButton entity="safety" title="SOS" columns={EXPORT_COLUMNS} rows={items} />
            <IconButton icon="plus" label="Log an SOS for a driver who phoned" tone="ink" size={44} onPress={() => router.push("/(ops)/sos/new")} />
          </SearchBox>
          <FilterMenus
            menus={[
              { label: "Status", options: toOptions(SAFETY_INCIDENT_STATUSES), value: status, onChange: setStatus },
              { label: "Type", options: toOptions(SAFETY_INCIDENT_TYPES), value: type, onChange: setType },
            ]}
          >
            {order.chip}
          </FilterMenus>
          {unseen.length > 0 ? (
            <Notice
              icon="alert-triangle"
              title={`${unseen.length} ${unseen.length === 1 ? "incident" : "incidents"} not acknowledged`}
              detail="Acknowledge it, then call the driver."
              onPress={() => router.push(`/(ops)/sos/${unseen[0]!.id}`)}
            />
          ) : null}
        </>
      }
      empty={
        search.query || status || type
          ? { icon: "search", title: "No matches", detail: "Try other words, or clear the filter." }
          : { icon: "check", title: "No incidents", detail: "SOS reports show up here." }
      }
      renderRow={(item) => (
        <ListRow
          title={item.driver_name ?? "Unnamed driver"}
          subtitle={`${sentence(item.type)} · ${formatLabel(item.severity)}`}
          meta={
            [
              item.acknowledged_at ? `Acknowledged ${formatRelativeTime(item.acknowledged_at)}` : needsAck(item) ? "Not acknowledged" : null,
              escalatedAt(item),
              item.logged_by_name ? `Logged by ${item.logged_by_name}` : null,
            ]
              .filter(Boolean)
              .join(" · ") || undefined
          }
          initials={item.driver_name ?? "?"}
          statusLabel={formatLabel(item.status)}
          statusVariant={STATUS_VARIANT[item.status] ?? "muted"}
          time={formatRelativeTime(item.created_at)}
          destructive={needsAck(item)}
          onPress={() => router.push(`/(ops)/sos/${item.id}`)}
          showChevron={false}
        />
      )}
    />
  )
}
