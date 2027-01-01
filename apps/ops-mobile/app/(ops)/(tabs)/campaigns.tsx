import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, Notice, Text, TourTarget, type as typeScale, useUi } from "@workspace/mobile-ui"
import {
  CAMPAIGN_STAGE_LABELS,
  OPS_CREATIVE_CHANGE_LABELS,
  campaignStage,
  formatDateTime,
  formatKes,
  formatLabel,
  formatRelativeTime,
  type CampaignListItemDto,
  type CampaignStage,
} from "@workspace/ops-contracts"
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
import { useSearch } from "@/lib/use-search"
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

const EXPORT_COLUMNS: ExportColumn<CampaignListItemDto>[] = [
  { header: "Submitted", value: (r) => formatDateTime(r.submitted_at ?? r.created_at) },
  { header: "Campaign", value: (r) => r.name },
  { header: "Account", value: (r) => r.advertiser_org_name },
  { header: "Contact", value: (r) => r.contact_email },
  { header: "Market", value: (r) => r.market },
  { header: "Format", value: (r) => formatLabel(r.format) },
  { header: "Budget (KES)", value: (r) => r.budget_kes },
  { header: "Starts", value: (r) => r.starts_on },
  { header: "Ends", value: (r) => r.ends_on },
  { header: "Status", value: (r) => formatLabel(r.status) },
  { header: "Creatives", value: (r) => r.creative_count },
]

/** Every campaign past draft. Opens on what's waiting for a decision, longest wait first. */
export default function CampaignsScreen() {
  usePageHeader("Campaigns")
  const ui = useUi()
  const router = useRouter()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const search = useSearch()
  const [chosen, setChosen] = useState<CampaignStage | null>("in_review")
  // A search looks through everything, whichever stage was open.
  const stage = search.query ? null : chosen
  const paged = stage === null || stage === "in_review"
  const selection = useSelection(`${stage}:${search.query}`)
  const [result, setResult] = useState<{ text: string; ok: boolean } | null>(null)

  const waiting = useQuery({ queryKey: ["campaigns", "bookings"], queryFn: () => client.bookings.list() })
  const board = useQuery({ queryKey: ["campaigns", "board"], queryFn: () => client.campaigns.board() })
  const list = useInfiniteQuery({
    queryKey: ["campaigns", "list", stage, search.query],
    queryFn: ({ pageParam }) =>
      client.campaigns.list({
        page: pageParam,
        search: search.query || undefined,
        ...(stage === "in_review" ? { status: "submitted", sort: "oldest" as const } : null),
      }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    enabled: paged,
  })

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
              <ListExportButton entity="campaigns" title="Campaigns" columns={EXPORT_COLUMNS} rows={source.items} selectedIds={selection.ids} />
            </SearchBox>
            <TourTarget id="campaigns-stages">
              <FilterChips
                options={STAGES.map((key) => {
                  const total = board.data?.columns.find((c) => c.stage === key)?.total
                  return { key, label: total ? `${CAMPAIGN_STAGE_LABELS[key]} · ${total}` : CAMPAIGN_STAGE_LABELS[key] }
                })}
                selected={stage}
                onSelect={(key) => {
                  search.setText("")
                  setChosen(key as CampaignStage | null)
                }}
                embedded
              />
            </TourTarget>
            {search.query ? null : (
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
            {search.query ? null : (
              <Button
                kind="secondary"
                size="medium"
                icon="calendar"
                label="Calendar and free space"
                onPress={() => router.push("/(ops)/campaigns/calendar")}
              />
            )}
            {result ? <Notice tone={result.ok ? "good" : "review"} title={result.text} onPress={() => setResult(null)} /> : null}
            {stage === "in_review" && source.items.length > 1 ? (
              <Text style={{ ...typeScale.meta, color: ui.muted }}>Longest wait first. Hold one to select several.</Text>
            ) : null}
          </>
        }
        empty={
          search.query
            ? { icon: "search", title: "No matches", detail: "Try the campaign's name, email or market." }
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
