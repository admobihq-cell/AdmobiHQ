import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query"
import { KpiStrip, KpiStripSkeleton } from "@workspace/mobile-charts"
import { Button, Notice, Text, TourTarget, type as typeScale, useServiceState, useUi } from "@workspace/mobile-ui"
import {
  CAMPAIGN_STAGE_LABELS,
  OPS_CREATIVE_CHANGE_LABELS,
  campaignQueueFigures,
  campaignStage,
  formatKes,
  formatRelativeTime,
  type CampaignListItemDto,
  type CampaignListQueryParams,
  type CampaignStage,
} from "@workspace/ops-contracts"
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
import { useChartPalette } from "@/lib/chart-palette"
import { useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { useListView } from "@/lib/use-list-view"
import { useSelection } from "@/lib/use-selection"

/** The web board's columns, in the order a reviewer needs them. */
const STAGES: CampaignStage[] = ["in_review", "live", "scheduled", "needs_changes", "completed", "closed"]

const STAGE_VARIANT: Record<CampaignStage, StatusChipVariant> = {
  draft: "muted",
  in_review: "progress",
  needs_changes: "attention",
  scheduled: "muted",
  live: "success",
  completed: "muted",
  closed: "muted",
}

/** The queue: longest wait first. */
const QUEUE = { status: "submitted", sort: "oldest" }
/** A search looks through everything, whichever stage was open. */
const WIDE = ["status", "sort"]
/** The other statuses aren't a stage, so a saved view that holds one shows it beside the filters. */
const CHIPS = { status: ["submitted"] }

/** Every campaign past draft. Opens on what's waiting for a decision, longest wait first. */
export default function CampaignsScreen() {
  usePageHeader("Campaigns")
  const ui = useUi()
  const palette = useChartPalette()
  const router = useRouter()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const view = useListView("campaigns", { start: QUEUE, wide: WIDE })
  const { search, filters } = view
  /**
   * A stage worked out from dates, which the list can't filter by, so it shows the board's column as it is. Any filter,
   * search or saved view goes to the list instead.
   */
  const [boardStage, setBoardStage] = useState<CampaignStage | null>(null)
  // A view or filter chosen from a stage leaves that stage for good; a search only steps out of it.
  if (boardStage !== null && view.filtered && !filters.search) setBoardStage(null)
  const paged = view.filtered || boardStage === null
  const stage = !paged ? boardStage : filters.status === "submitted" ? "in_review" : null
  const openStage = (next: CampaignStage | null) => {
    setBoardStage(next === "in_review" ? null : next)
    if (next === null || next === "in_review") view.change({ search: null, status: null, sort: null, ...(next ? QUEUE : null) })
    else view.open({})
  }
  const selection = useSelection(`${stage}:${view.rowsKey}`)
  const [result, setResult] = useState<{ text: string; ok: boolean } | null>(null)

  const waiting = useQuery({ queryKey: ["campaigns", "bookings"], queryFn: () => client.bookings.list() })
  const board = useQuery({ queryKey: ["campaigns", "board"], queryFn: () => client.campaigns.board() })
  const list = useInfiniteQuery({
    queryKey: ["campaigns", "list", filters],
    queryFn: ({ pageParam }) =>
      client.campaigns.list({ page: pageParam, ...filters } as CampaignListQueryParams),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    enabled: paged,
  })

  const out = useServiceState() !== "up"
  const figures = board.data && campaignQueueFigures(board.data, new Date())
  const column = board.data?.columns.find((c) => c.stage === stage)
  const source = paged
    ? pagedSource(list)
    : {
        items: (column?.items ?? []) as CampaignListItemDto[],
        loading: board.isLoading,
        refreshing: board.isRefetching,
        error: board.error,
        refetch: () => void board.refetch(),
      }
  const capped = !paged && column && column.total > column.items.length

  return (
    <View style={{ flex: 1 }}>
      {selection.active ? (
        <SelectionBar
          count={selection.ids.size}
          noun="campaigns"
          suspended={source.items.filter((item) => item.org_suspended && selection.ids.has(item.id)).length}
          onClear={selection.clear}
          onApprove={() => client.campaigns.bulkReview({ ids: [...selection.ids], decision: "approved" })}
          onReject={(reason) => client.campaigns.bulkReview({ ids: [...selection.ids], decision: "rejected", reason })}
          onDone={(text, ok) => {
            setResult({ text, ok })
            selection.clear()
            void queryClient.invalidateQueries({ queryKey: ["campaigns"] })
          }}
        />
      ) : null}
      <RecordList
        source={{
          ...source,
          refetch: () => {
            source.refetch()
            if (paged) void board.refetch()
            void waiting.refetch()
          },
        }}
        selection={paged ? selection : undefined}
        skeleton={<SkeletonListRows lead="company" />}
        header={
          <>
            <SearchBox value={search.text} onChange={search.setText} placeholder="Search name, email or market">
              <FilteredExportButton
                list={view}
                listKey="campaigns"
                rows={source.items}
                total={paged ? list.data?.pages[0]?.total : undefined}
                newestOf={paged ? undefined : column?.total}
                selectedIds={selection.ids}
              />
            </SearchBox>
            <TourTarget id="campaigns-stages" style={{ gap: 10 }}>
              <ListFilterBar
                list={view}
                lead={{
                  label: "Stage",
                  options: STAGES.map((key) => {
                    const total = board.data?.columns.find((c) => c.stage === key)?.total
                    return { value: key, label: total ? `${CAMPAIGN_STAGE_LABELS[key]} · ${total}` : CAMPAIGN_STAGE_LABELS[key] }
                  }),
                  // A status that isn't a stage is neither one of these nor "All".
                  value: stage ?? filters.status ?? null,
                  onChange: (key) => openStage(key as CampaignStage | null),
                }}
                chips={CHIPS}
                menus={paged}
              />
            </TourTarget>
            {filters.search ? null : (
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Button size="medium" icon="phone-call" label="Book for a customer" onPress={() => router.push("/(ops)/campaigns/book" as never)} style={{ flex: 1 }} />
                <Button
                  kind="secondary"
                  size="medium"
                  label={waiting.data?.items.length ? `Waiting · ${waiting.data.items.length}` : "Waiting"}
                  accessibilityHint="Bookings waiting on the customer"
                  onPress={() => router.push("/(ops)/campaigns/bookings" as never)}
                />
              </View>
            )}
            {filters.search ? null : (
              <Button
                kind="secondary"
                size="medium"
                icon="calendar"
                label="Calendar and free space"
                onPress={() => router.push("/(ops)/campaigns/calendar")}
              />
            )}
            {filters.search ? null : figures ? (
              <KpiStrip
                palette={palette}
                items={[
                  { label: "Oldest in queue", value: figures.oldest, note: figures.oldest === "—" ? (out ? "Couldn't refresh" : "Queue is clear") : "Waiting for review" },
                  { label: "Approved, not funded", value: figures.unfunded, note: "Can't go live yet" },
                  { label: "Starting this week", value: figures.starting, note: "Next 7 days" },
                  { label: "Ending this week", value: figures.ending, note: "Next 7 days" },
                ]}
              />
            ) : board.isPending ? (
              <KpiStripSkeleton palette={palette} />
            ) : null}
            {result ? <Notice tone={result.ok ? "good" : "review"} title={result.text} onPress={() => setResult(null)} /> : null}
            {stage === "in_review" && filters.sort === "oldest" && source.items.length > 1 ? (
              <Text style={{ ...typeScale.meta, color: ui.muted }}>Longest wait first. Hold one to select several.</Text>
            ) : null}
          </>
        }
        empty={
          filters.search
            ? { icon: "search", title: "No matches", detail: "Try the campaign's name, email or market." }
            : Object.keys(filters).some((name) => name !== "status" && name !== "sort")
              ? { icon: "search", title: "No matches", detail: "Nothing fits these filters. Clear them to see the rest." }
              : stage === "in_review"
              ? { icon: "check", title: "Nothing to review", detail: "Campaigns show up here as advertisers send them in." }
              : { icon: "monitor", title: "No campaigns here" }
        }
        footer={
          capped ? (
            <Text style={{ ...typeScale.meta, color: ui.muted, textAlign: "center", paddingTop: 12 }}>
              Showing the newest {column.items.length} of {column.total}. Search to find an older one.
            </Text>
          ) : undefined
        }
        renderRow={(item, selecting) => {
          const itemStage = campaignStage(item.status, item.flight_phase)
          const waiting = itemStage === "in_review"
          return (
            <ListRow
              title={item.name}
              subtitle={item.advertiser_org_name || item.contact_email || undefined}
              meta={[
                item.budget_kes ? formatKes(Number(item.budget_kes)) : null,
                `${item.creative_count} ${item.creative_count === 1 ? "creative" : "creatives"}`,
                item.adds_budget ? "Adds budget" : null,
                item.artwork_change ? OPS_CREATIVE_CHANGE_LABELS[item.artwork_change] : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              initials={item.advertiser_org_name || item.name}
              company
              // In the queue, whether it's paid for matters more than the status they all share.
              statusLabel={stage === "in_review" && item.funded_at !== undefined ? (item.funded_at ? "Funded" : "Not funded") : CAMPAIGN_STAGE_LABELS[itemStage]}
              statusVariant={stage === "in_review" && item.funded_at !== undefined ? (item.funded_at ? "success" : "muted") : STAGE_VARIANT[itemStage]}
              time={formatRelativeTime(item.submitted_at ?? item.created_at)}
              onPress={() => (selecting ? selection.toggle(item.id) : router.push(`/(ops)/campaigns/${item.id}`))}
              onLongPress={paged && waiting ? () => selection.toggle(item.id) : undefined}
              showChevron={false}
            />
          )
        }}
      />
    </View>
  )
}
