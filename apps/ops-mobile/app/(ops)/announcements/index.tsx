import { useInfiniteQuery, useQuery } from "@tanstack/react-query"
import { Button, Notice, Segmented, TourTarget } from "@workspace/mobile-ui"
import {
  HOLIDAY_STATE_LABELS,
  INTENT_LABELS,
  describeAudience,
  describeChannels,
  describeHolidayAudience,
  formatDate,
  formatDateTime,
  formatLabel,
  formatRelativeTime,
  holidayState,
  nairobiDay,
  type AnnouncementDto,
} from "@workspace/ops-contracts"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"

import { AnnouncementDetailSheet } from "@/components/announcements/announcement-detail-sheet"
import { ListExportButton } from "@/components/app/export-button"
import { FilterMenus, useOldestFirst } from "@/components/app/filter-menus"
import { ListRow } from "@/components/app/list-row"
import { pagedSource, RecordList } from "@/components/app/record-list"
import { SkeletonListRows } from "@/components/app/skeleton"
import { SearchBox } from "@/components/ui/search-box"
import type { ExportColumn } from "@/lib/export-list"
import { useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { sentence } from "@/lib/sentence"
import { useAnnouncementTemplates } from "@/lib/use-announcement-templates"
import { holidaysQuery } from "@/lib/use-holidays"
import { useSearch } from "@/lib/use-search"

type View = "sent" | "templates" | "holidays"
const VIEWS: { value: View; label: string }[] = [
  { value: "sent", label: "Sent" },
  { value: "templates", label: "Templates" },
  { value: "holidays", label: "Holidays" },
]

const EXPORT_COLUMNS: ExportColumn<AnnouncementDto>[] = [
  { header: "Sent", value: (r) => formatDateTime(r.created_at) },
  { header: "Title", value: (r) => r.title },
  { header: "Category", value: (r) => r.category },
  { header: "Audience", value: (r) => describeAudience(r) },
  { header: "Delivered", value: (r) => `${r.delivered_count}/${r.target_count}` },
  { header: "Status", value: (r) => (r.deleted_at ? "deleted" : r.status) },
  { header: "Sent by", value: (r) => r.sent_by_email },
]

/** What's been sent to advertisers and drivers and how each one went, and the ready-made wording. */
export default function AnnouncementsScreen() {
  usePageHeader("Announcements")
  // A reminder to confirm a holiday opens straight on that tab.
  const params = useLocalSearchParams<{ view?: string }>()
  const [view, setView] = useState<View>(VIEWS.find((v) => v.value === params.view)?.value ?? "sent")
  const tabs = <Segmented fill options={VIEWS} value={view} onChange={setView} />
  return view === "sent" ? <Sent tabs={tabs} /> : view === "templates" ? <Templates tabs={tabs} /> : <Holidays tabs={tabs} />
}

function Sent({ tabs }: { tabs: React.ReactElement }) {
  const client = useOpsClient()
  const router = useRouter()
  const search = useSearch()
  const order = useOldestFirst()
  const [open, setOpen] = useState<AnnouncementDto | null>(null)
  const query = useInfiniteQuery({
    queryKey: ["announcements", "list", order.sortDir, search.query],
    queryFn: ({ pageParam }) => client.notifications.list({ page: pageParam, pageSize: 20, search: search.query || undefined, sortDir: order.sortDir }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
  })
  const source = pagedSource(query)
  return (
    <>
      <RecordList
        inset={14}
        source={source}
        skeleton={<SkeletonListRows lead="none" />}
        header={
          <>
            {tabs}
            <TourTarget id="announcements-tools">
              <SearchBox value={search.text} onChange={search.setText} placeholder="Title or message">
                <Button size="medium" icon="plus" label="New" onPress={() => router.push("/(ops)/announcements/new")} />
                <ListExportButton entity="announcements" title="Announcements" columns={EXPORT_COLUMNS} rows={source.items} />
              </SearchBox>
            </TourTarget>
            <FilterMenus menus={[]}>{order.chip}</FilterMenus>
          </>
        }
        empty={
          search.query
            ? { icon: "search", title: "No matches", detail: "Try other words." }
            : { icon: "send", title: "Nothing sent yet", detail: "Announcements you send show up here with how many people they reached." }
        }
        renderRow={(item) => (
          <ListRow
            title={item.title}
            subtitle={`${sentence(item.category ?? "announcement")} · ${describeAudience(item)}`}
            meta={`${item.delivered_count} of ${item.target_count} delivered`}
            statusLabel={item.deleted_at ? "Deleted" : formatLabel(item.status)}
            statusVariant={item.deleted_at || item.status === "failed" ? "attention" : "muted"}
            time={formatRelativeTime(item.created_at)}
            onPress={() => setOpen(item)}
            showChevron={false}
          />
        )}
      />
      <AnnouncementDetailSheet key={open?.id} announcement={open} onClose={() => setOpen(null)} />
    </>
  )
}

function Templates({ tabs }: { tabs: React.ReactElement }) {
  const router = useRouter()
  const query = useAnnouncementTemplates()
  return (
    <RecordList
      inset={14}
      source={{ items: query.data ?? [], loading: query.isPending, refreshing: query.isRefetching, error: query.error, refetch: () => void query.refetch() }}
      skeleton={<SkeletonListRows lead="none" end="chevron" count={5} />}
      header={
        <>
          {tabs}
          <Button kind="secondary" icon="plus" label="New template" onPress={() => router.push("/(ops)/announcements/templates/new" as never)} />
        </>
      }
      empty={{ icon: "file-text", title: "No templates yet", detail: "Save wording you use often, then start a message to chosen advertisers from it." }}
      renderRow={(t) => (
        <ListRow
          title={t.name}
          subtitle={t.title}
          meta={`${INTENT_LABELS[t.intent] ?? formatLabel(t.intent)} · ${describeChannels(t.default_channels)}`}
          onPress={() => router.push(`/(ops)/announcements/templates/${t.id}` as never)}
        />
      )}
    />
  )
}

function Holidays({ tabs }: { tabs: React.ReactElement }) {
  const router = useRouter()
  const query = useQuery(holidaysQuery(useOpsClient()))
  const today = nairobiDay(new Date())
  return (
    <RecordList
      inset={14}
      source={{ items: query.data?.items ?? [], loading: query.isPending, refreshing: query.isRefetching, error: query.error, refetch: () => void query.refetch() }}
      skeleton={<SkeletonListRows lead="none" end="chevron" count={8} />}
      header={
        <>
          {tabs}
          {query.data && !query.data.greetings_on ? (
            <Notice tone="neutral" title="Holiday greetings are switched off" detail="Nothing is sent until an admin turns them on in Account, under Flags." />
          ) : null}
          <Button kind="secondary" icon="plus" label="Add a holiday" onPress={() => router.push("/(ops)/announcements/holidays/new" as never)} />
        </>
      }
      empty={{ icon: "calendar", title: "No holidays planned", detail: "Add one to greet advertisers and drivers on the day." }}
      renderRow={(h) => {
        const state = holidayState(h, today)
        return (
          <ListRow
            title={h.name}
            subtitle={`${h.needs_confirmation && !h.date_confirmed ? "About " : ""}${formatDate(h.date)}`}
            meta={h.audiences.length > 1 ? describeChannels(h.channels) : `${describeHolidayAudience(h.audiences)} · ${describeChannels(h.channels)}`}
            statusLabel={HOLIDAY_STATE_LABELS[state]}
            statusVariant={state === "confirm" || state === "missed" ? "attention" : "muted"}
            onPress={() => router.push(`/(ops)/announcements/holidays/${h.id}` as never)}
          />
        )
      }}
    />
  )
}
