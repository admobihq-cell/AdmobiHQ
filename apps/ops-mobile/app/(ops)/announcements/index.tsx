import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, Notice, Segmented, TourTarget, radii, useUi } from "@workspace/mobile-ui"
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
  holidayIsOpen,
  holidayRepeats,
  holidayState,
  holidayTurnOnQuestion,
  nairobiDay,
  type AnnouncementDto,
  type HolidayGreetingDto,
  type HolidayListDto,
  type OpsPictureDto,
} from "@workspace/ops-contracts"
import { SECOND_PRESS_MS } from "@workspace/ops-contracts/campaign-change-format"
import { Image } from "expo-image"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useRef, useState } from "react"
import { Alert, Switch, View as Box } from "react-native"

import { AnnouncementDetailSheet } from "@/components/announcements/announcement-detail-sheet"
import { PictureSheet, usePictures } from "@/components/announcements/pictures"
import { ListExportButton } from "@/components/app/export-button"
import { FilterMenus, useOldestFirst } from "@/components/app/filter-menus"
import { ListRow } from "@/components/app/list-row"
import { pagedSource, RecordList } from "@/components/app/record-list"
import { SkeletonListRows } from "@/components/app/skeleton"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { SearchBox } from "@/components/ui/search-box"
import type { ExportColumn } from "@/lib/export-list"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { sentence } from "@/lib/sentence"
import { useAnnouncementTemplates } from "@/lib/use-announcement-templates"
import { HOLIDAYS_KEY, holidaysQuery } from "@/lib/use-holidays"
import { useSearch } from "@/lib/use-search"

type View = "sent" | "templates" | "holidays" | "pictures"
const VIEWS: { value: View; label: string }[] = [
  { value: "sent", label: "Sent" },
  { value: "templates", label: "Templates" },
  { value: "holidays", label: "Holidays" },
  { value: "pictures", label: "Pictures" },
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
  return view === "sent" ? <Sent tabs={tabs} /> : view === "templates" ? <Templates tabs={tabs} /> : view === "holidays" ? <Holidays tabs={tabs} /> : <Pictures tabs={tabs} />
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
  return (
    <RecordList
      inset={14}
      source={{ items: query.data?.items ?? [], loading: query.isPending, refreshing: query.isRefetching, error: query.error, refetch: () => void query.refetch() }}
      skeleton={<SkeletonListRows lead="none" end="chevron" count={8} />}
      header={
        <>
          {tabs}
          {query.data && !query.data.greetings_on ? (
            <Notice tone="neutral" title="Holiday greetings are switched off" detail="Nothing goes out until an admin turns them on in Account, under Flags. The switches below are still saved." />
          ) : null}
          {query.data?.to_add.map((h) => (
            <Notice
              key={`${h.name} ${h.date}`}
              tone="neutral"
              title={`${h.name} falls twice that year`}
              detail={`The second time is around ${formatDate(h.date)}. Add it with Add a holiday, once the date is announced.`}
            />
          ))}
          <Button kind="secondary" icon="plus" label="Add a holiday" onPress={() => router.push("/(ops)/announcements/holidays/new" as never)} />
        </>
      }
      empty={{ icon: "calendar", title: "No holidays planned", detail: "Add one to greet advertisers and drivers on the day." }}
      renderRow={(h) => <HolidayRow holiday={h} greetingsOn={query.data?.greetings_on ?? false} />}
    />
  )
}

/** The team's own pictures, for announcements and greetings. */
function Pictures({ tabs }: { tabs: React.ReactElement }) {
  const ui = useUi()
  const search = useSearch()
  const query = usePictures(search.query)
  const [open, setOpen] = useState<OpsPictureDto | "new" | null>(null)
  return (
    <>
      <RecordList
        inset={98}
        source={pagedSource(query)}
        skeleton={<SkeletonListRows lead="company" end="none" count={6} />}
        header={
          <>
            {tabs}
            <SearchBox value={search.text} onChange={search.setText} placeholder="Name or description">
              <Button size="medium" icon="plus" label="Add" onPress={() => setOpen("new")} />
            </SearchBox>
          </>
        }
        empty={
          search.query
            ? { icon: "search", title: "No matches", detail: "Try other words." }
            : { icon: "image", title: "No pictures yet", detail: "Add one to use it in announcements and holiday greetings." }
        }
        renderRow={(picture) => (
          <Box style={{ flexDirection: "row", alignItems: "center", paddingLeft: 14 }}>
            <Image source={{ uri: picture.url }} contentFit="cover" accessible={false} style={{ width: 72, height: 36, borderRadius: radii.tile, backgroundColor: ui.fill }} />
            <Box style={{ flex: 1, minWidth: 0 }}>
              <ListRow
                title={picture.name}
                subtitle={picture.alt}
                meta={picture.used_by.length > 0 ? `Used for ${picture.used_by.join(", ")}` : undefined}
                onPress={() => setOpen(picture)}
              />
            </Box>
          </Box>
        )}
      />
      <PictureSheet key={open === "new" ? "new" : open?.id} picture={open} onClose={() => setOpen(null)} />
    </>
  )
}

/** A greeting with its switch beside it, not in it: a screen reader can't reach a control inside a button. */
function HolidayRow({ holiday: h, greetingsOn }: { holiday: HolidayGreetingDto; greetingsOn: boolean }) {
  const router = useRouter()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const [question, setQuestion] = useState<string | null>(null)
  const askedAt = useRef(0)
  const change = useMutation({
    mutationFn: (enabled: boolean) => client.holidays.update(h.id, { enabled }),
    onSuccess: (saved) => {
      queryClient.setQueryData<HolidayListDto>(HOLIDAYS_KEY, (now) => now && { ...now, items: now.items.map((i) => (i.id === saved.id ? saved : i)) })
    },
    onError: (error) => Alert.alert(`${h.name} wasn't changed`, formatOpsError(error, API_URL)),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: HOLIDAYS_KEY }),
  })
  const today = nairobiDay(new Date())
  const state = holidayState(h, today)
  const flip = () => {
    const ask = holidayTurnOnQuestion(h, greetingsOn, new Date())
    if (!ask) return change.mutate(!h.enabled)
    askedAt.current = Date.now()
    setQuestion(ask)
  }
  const day = `${h.needs_confirmation && !h.date_confirmed ? "About " : ""}${formatDate(h.date)}`
  return (
    <Box style={{ flexDirection: "row", alignItems: "center", paddingRight: 14 }}>
      <Box style={{ flex: 1, minWidth: 0 }}>
        <ListRow
          title={h.name}
          subtitle={[day, holidayRepeats(h)].filter(Boolean).join(" · ")}
          meta={h.audiences.length > 1 ? describeChannels(h.channels) : `${describeHolidayAudience(h.audiences)} · ${describeChannels(h.channels)}`}
          statusLabel={HOLIDAY_STATE_LABELS[state]}
          statusVariant={state === "confirm" || state === "missed" || state === "failed" ? "attention" : "muted"}
          onPress={() => router.push(`/(ops)/announcements/holidays/${h.id}` as never)}
          showChevron={false}
        />
      </Box>
      <Switch
        value={change.isPending ? change.variables : h.enabled}
        onValueChange={flip}
        disabled={change.isPending || !holidayIsOpen(h, today)}
        accessibilityLabel={`Send the ${h.name} ${h.year} greeting`}
      />
      <ConfirmDialog
        visible={question !== null}
        title={`Turn on ${h.name}?`}
        message={question ?? ""}
        confirmLabel="Turn on"
        onConfirm={() => {
          // A quick second tap on the switch lands here.
          if (Date.now() - askedAt.current < SECOND_PRESS_MS) return
          setQuestion(null)
          change.mutate(true)
        }}
        onCancel={() => setQuestion(null)}
      />
    </Box>
  )
}
