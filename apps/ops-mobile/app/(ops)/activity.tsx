import { useInfiniteQuery } from "@tanstack/react-query"
import { Row, SkeletonRows, Text, TourTarget, type as typeScale, useUi } from "@workspace/mobile-ui"
import { AUDIT_ACTIONS, AUDIT_APPS, AUDIT_ENTITY_TYPES, auditEntityLabel, formatDateTime, formatLabel, formatRelativeTime, type AuditEventDto } from "@workspace/ops-contracts"
import { useState } from "react"

import { ListExportButton } from "@/components/app/export-button"
import { FilterMenus, useOldestFirst } from "@/components/app/filter-menus"
import { pagedSource, RecordList } from "@/components/app/record-list"
import { SearchBox } from "@/components/ui/search-box"
import { activityIcon } from "@/lib/activity-feed"
import type { ExportColumn } from "@/lib/export-list"
import { useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { sentence } from "@/lib/sentence"
import { useSearch } from "@/lib/use-search"

const toOptions = (keys: readonly string[]) => keys.map((value) => ({ value, label: sentence(value) }))

const EXPORT_COLUMNS: ExportColumn<AuditEventDto>[] = [
  { header: "When", value: (r) => formatDateTime(r.created_at) },
  { header: "Actor", value: (r) => r.actor_email ?? formatLabel(r.actor_type) },
  { header: "App", value: (r) => r.app },
  { header: "Action", value: (r) => formatLabel(r.action) },
  { header: "Entity", value: (r) => `${auditEntityLabel(r.entity_type)}${r.entity_id ? ` #${r.entity_id}` : ""}` },
  { header: "Summary", value: (r) => r.summary },
]

/** Who changed what: staff edits, public forms and announcements. */
export default function ActivityScreen() {
  usePageHeader("Activity")
  const ui = useUi()
  const client = useOpsClient()
  const search = useSearch()
  const order = useOldestFirst()
  const [kind, setKind] = useState<string | null>(null)
  const [action, setAction] = useState<string | null>(null)
  const [app, setApp] = useState<string | null>(null)
  const query = useInfiniteQuery({
    queryKey: ["activity", "list", kind, action, app, order.sortDir, search.query],
    queryFn: ({ pageParam }) => 
      client.audit.list({
        page: pageParam,
        pageSize: 30,
        search: search.query || undefined,
        entity_type: kind ?? undefined,
        action: action ?? undefined,
        app: app ?? undefined,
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
            <ListExportButton entity="activity" title="Activity" columns={EXPORT_COLUMNS} rows={source.items} />
          </SearchBox>
          <TourTarget id="activity-kinds">
            <FilterMenus
              menus={[
                { label: "Record", options: AUDIT_ENTITY_TYPES.map((value) => ({ value, label: sentence(auditEntityLabel(value)) })), value: kind, onChange: setKind },
                { label: "Action", options: toOptions(AUDIT_ACTIONS), value: action, onChange: setAction },
                { label: "App", options: toOptions(AUDIT_APPS), value: app, onChange: setApp },
              ]}
            >
              {order.chip}
            </FilterMenus>
          </TourTarget>
        </>
      }
      empty={
        search.query || kind || action || app
          ? { icon: "search", title: "No matches", detail: "Try other words, or clear a filter." }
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
