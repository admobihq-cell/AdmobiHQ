import { useMemo, useState } from "react"
import { FlatList, RefreshControl, View } from "react-native"
import { Text } from "@workspace/mobile-ui"
import { useRouter } from "expo-router"
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query"
import { formatDateTime, formatLabel } from "@workspace/ops-contracts"
import type { CampaignListItemDto } from "@workspace/ops-contracts"

import { FilterChips } from "@/components/app/filter-chips"
import { ExportButton } from "@/components/app/export-button"
import { SelectionBar } from "@/components/app/selection-bar"
import { ListRow } from "@/components/app/list-row"
import { SkeletonTriageRows } from "@/components/app/skeleton"
import type { StatusChipVariant } from "@/components/app/status-chip"
import { CheckboxOff, CheckboxOn, MonitorPlay } from "@/components/icons"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { EmptyState } from "@/components/ui"
import { PageHero } from "@/components/ui/page-hero"
import { useChartPalette } from "@/lib/chart-palette"
import { exportRows, tableCells, type ExportColumn } from "@/lib/export-list"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { useSelection } from "@/lib/use-selection"
import { radius, spacing, useThemeColors, useThemedStyles } from "@/lib/theme"

const STATUS_FILTERS = [
  { key: "submitted", label: "Submitted" },
  { key: "approved", label: "Approved" },
  { key: "changes_requested", label: "Changes requested" },
  { key: "rejected", label: "Rejected" },
  { key: "cancelled", label: "Cancelled" },
]

const STATUS_VARIANTS: Record<string, StatusChipVariant> = {
  submitted: "progress",
  approved: "success",
  rejected: "muted",
  changes_requested: "attention",
  cancelled: "muted",
  draft: "muted",
}

/** Flight window and creative count are what a reviewer triages on, so they
 * go in the row rather than only on the detail screen. */
function subtitleFor(item: CampaignListItemDto): string | undefined {
  const flight = item.starts_on && item.ends_on ? `${item.starts_on} → ${item.ends_on}` : null
  const creatives = `${item.creative_count} creative${item.creative_count === 1 ? "" : "s"}`
  return [item.contact_email, item.market, flight, creatives].filter(Boolean).join(" · ") || undefined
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

export default function CampaignsScreen() {
  usePageHeader("Campaigns")
  const router = useRouter()
  const client = useOpsClient()
  const colors = useThemeColors()
  const [status, setStatus] = useState<string | null>(null)
  const queryClient = useQueryClient()
  const palette = useChartPalette()
  const selection = useSelection(status)
  const [exportError, setExportError] = useState<string | null>(null)
  const [result, setResult] = useState<{ text: string; ok: boolean } | null>(null)

  const query = useInfiniteQuery({
    queryKey: ["campaigns", "list", status],
    queryFn: ({ pageParam }) =>
      client.campaigns.list({ page: pageParam, status: status ?? undefined }),
    initialPageParam: 1,
    getNextPageParam: (lastPage) =>
      lastPage.page < lastPage.totalPages ? lastPage.page + 1 : undefined,
  })

  const items = useMemo(
    () => query.data?.pages.flatMap((page) => page.items) ?? [],
    [query.data],
  )
  const error = query.error ? formatOpsError(query.error, API_URL) : null

  const styles = useThemedStyles((c) => ({
    container: { flex: 1, backgroundColor: c.bg },
    header: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm, gap: spacing.sm },
    list: { paddingBottom: spacing.xl },
    grouped: {
      marginHorizontal: spacing.lg,
      backgroundColor: c.surface,
      borderRadius: radius.lg,
      overflow: "hidden" as const,
    },
    rowWrapper: {
      marginHorizontal: spacing.lg,
      backgroundColor: c.surface,
      borderLeftWidth: 1,
      borderRightWidth: 1,
      borderColor: c.border,
    },
    rowFirst: { borderTopWidth: 1, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
    rowLast: { borderBottomWidth: 1, borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg, marginBottom: spacing.md },
    separator: { height: 1, backgroundColor: c.border, marginLeft: spacing.md },
  }))

  const listHeader = (
    <View style={styles.header}>
      <PageHero
        icon={MonitorPlay}
        title="Campaigns"
        compact
        description="Review advertiser campaigns and their creative before they run."
      />
      <FilterChips options={STATUS_FILTERS} selected={status} onSelect={setStatus} embedded />
      {result ? (
        <Text
          accessibilityRole="alert"
          onPress={() => setResult(null)}
          style={{ color: result.ok ? palette.good : palette.warning, fontSize: 14, fontWeight: "600" }}
        >
          {result.text}
        </Text>
      ) : null}
      {items.length > 0 ? (
        <ExportButton
          label={selection.active ? `Export ${selection.ids.size} selected` : "Export"}
          onError={setExportError}
          onExport={async (kind) => {
            setExportError(null)
            const rows = (selection.active ? items.filter((i) => selection.ids.has(i.id)) : items).slice(0, 500)
            const { headers, cells } = tableCells(EXPORT_COLUMNS, rows)
            await exportRows({ client, kind, entity: "campaigns", title: "Campaigns", headers, rows: cells, selected: selection.active })
          }}
        />
      ) : null}
      {exportError ? <ApiErrorBanner message={exportError} onRetry={() => setExportError(null)} /> : null}
      {error ? (
        <ApiErrorBanner message={error} onRetry={() => void query.refetch()} />
      ) : null}
    </View>
  )

  if (query.isPending) {
    return (
      <View style={styles.container}>
        {listHeader}
        <View style={styles.grouped}>
          <SkeletonTriageRows count={6} />
        </View>
      </View>
    )
  }

  return (
    <View style={styles.container}>
      {selection.active ? (
        <SelectionBar
          count={selection.ids.size}
          noun="campaigns"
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
      <FlatList
        data={items}
        keyExtractor={(item) => String(item.id)}
        ListHeaderComponent={listHeader}
        refreshControl={
          <RefreshControl
            refreshing={query.isRefetching && !query.isFetchingNextPage}
            onRefresh={() => void query.refetch()}
            tintColor={colors.primary}
          />
        }
        onEndReached={() => {
          if (!query.isFetchingNextPage && query.hasNextPage) void query.fetchNextPage()
        }}
        onEndReachedThreshold={0.4}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          error ? null : (
            <EmptyState
              icon={MonitorPlay}
              title="No campaigns"
              description={status ? "No campaigns with this status." : "Submitted campaigns will appear here."}
            />
          )
        }
        renderItem={({ item, index }: { item: CampaignListItemDto; index: number }) => (
          <View
            style={[
              styles.rowWrapper,
              index === 0 && styles.rowFirst,
              index === items.length - 1 && styles.rowLast,
            ]}
          >
            <ListRow
              title={item.name}
              subtitle={subtitleFor(item)}
              meta={formatDateTime(item.submitted_at ?? item.created_at)}
              initials={item.name}
              statusLabel={formatLabel(item.status)}
              statusVariant={STATUS_VARIANTS[item.status] ?? "muted"}
              onPress={() => (selection.active ? selection.toggle(item.id) : router.push(`/(ops)/campaigns/${item.id}`))}
              onLongPress={() => selection.toggle(item.id)}
              showChevron={!selection.active}
              rightElement={
                selection.active ? (
                  selection.ids.has(item.id) ? (
                    <CheckboxOn color={palette.good} size={22} />
                  ) : (
                    <CheckboxOff color={palette.muted} size={22} />
                  )
                ) : undefined
              }
            />
            {index < items.length - 1 ? <View style={styles.separator} /> : null}
          </View>
        )}
      />
    </View>
  )
}
