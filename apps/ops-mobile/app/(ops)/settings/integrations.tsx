import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChartCard, ChartSkeleton, DonutChart, HeroMetric, KpiStrip, KpiStripSkeleton } from "@workspace/mobile-charts"
import { Button, Card, Divided, EmptyState, LoadError, Screen, SkeletonRows, Text, type, useUi, useHideAmounts } from "@workspace/mobile-ui"
import type { IntegrationDto } from "@workspace/ops-contracts"
import {
  CATEGORIES,
  CATEGORY_LABEL,
  RATES_AS_OF,
  SEED_INTEGRATIONS,
  STATUSES,
  STATUS_LABEL,
  USD_KES,
  formatKes,
  formatUsd,
  monthlyUsd,
} from "@workspace/ops-contracts/integration-costs"
import { useState } from "react"
import { Alert } from "react-native"

import { ListExportButton } from "@/components/app/export-button"
import { FilterMenus } from "@/components/app/filter-menus"
import { ListRow } from "@/components/app/list-row"
import { PickedBar, SelectableRow } from "@/components/app/record-list"
import { SectionLabel } from "@/components/app/section-label"
import { CYCLE_LABEL, IntegrationSheet, integrationsKey } from "@/components/settings/integration-sheet"
import { SearchBox } from "@/components/ui/search-box"
import { useChartPalette } from "@/lib/chart-palette"
import type { ExportColumn } from "@/lib/export-list"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsAuthReady, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { useSelection } from "@/lib/use-selection"

const EXPORT_COLUMNS: ExportColumn<IntegrationDto>[] = [
  { header: "Service", value: (i) => i.name },
  { header: "Category", value: (i) => CATEGORY_LABEL[i.category] ?? i.category },
  { header: "Purpose", value: (i) => i.purpose },
  { header: "Plan", value: (i) => i.plan },
  { header: "Cost", value: (i) => `${i.cost} ${i.currency}` },
  { header: "Billing", value: (i) => CYCLE_LABEL[i.billing_cycle] ?? i.billing_cycle },
  { header: "Monthly USD", value: (i) => formatUsd(monthlyUsd(i), true) },
  { header: "Status", value: (i) => STATUS_LABEL[i.status] ?? i.status },
  { header: "Owner", value: (i) => i.owner },
]

/**
 * The integrations ledger: every tool and subscription the company pays for, with the monthly USD and
 * KES totals the ops console shows (computed by the API with the console's own function). Ops admin only,
 * which `AccessGate` checks before this mounts.
 */
export default function IntegrationsScreen() {
  const { hide } = useHideAmounts()
  usePageHeader("Integrations")
  const ui = useUi()
  const palette = useChartPalette()
  const client = useOpsClient()
  const authReady = useOpsAuthReady()
  const [editing, setEditing] = useState<IntegrationDto | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const query = useQuery({ queryKey: integrationsKey, queryFn: () => client.integrations.list(), enabled: authReady })
  const { data } = query
  const queryClient = useQueryClient()
  const [text, setText] = useState("")
  const [category, setCategory] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const term = text.trim().toLowerCase()
  const items = (data?.items ?? []).filter(
    (i) =>
      (!category || i.category === category) &&
      (!status || i.status === status) &&
      (!term || [i.name, i.purpose, i.plan, i.owner].some((v) => v?.toLowerCase().includes(term))),
  )
  const selection = useSelection(`${category}:${status}:${term}`)
  const exportButton = <ListExportButton entity="admin" title="Integrations" columns={EXPORT_COLUMNS} rows={items} selectedIds={selection.ids} />
  const seed = useMutation({
    mutationFn: () => client.integrations.seed(),
    onError: (error) => Alert.alert("Couldn't load the starter list", formatOpsError(error, API_URL)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: integrationsKey }),
  })

  const open = (item: IntegrationDto | null) => {
    setEditing(item)
    setSheetOpen(true)
  }

  return (
    <>
      <Screen
        refreshing={query.isRefetching}
        onRefresh={() => void query.refetch()}
        footer={data ? <Button icon="plus" label="Add an integration" onPress={() => open(null)} style={{ flex: 1 }} /> : undefined}
      >
        {data ? (
          <>
            <HeroMetric label="Monthly cost" value={formatKes(data.totals.monthlyKes)} palette={palette} />
            <Text style={{ ...type.meta, color: ui.muted }}>
              {`${formatUsd(data.totals.monthlyUsd)} a month at 1 USD = KES ${USD_KES} (as of ${RATES_AS_OF}).`}
              {data.totals.usageNames.length > 0 ? ` Usage-based tools count at their typical spend: ${data.totals.usageNames.join(", ")}.` : ""}
            </Text>
            <KpiStrip
              palette={palette}
              items={[
                { label: "Annual", value: formatUsd(data.totals.annualUsd), note: "Monthly × 12" },
                { label: "Active tools", value: String(data.totals.activeCount), note: "Status active" },
                { label: "Free tools", value: String(data.totals.freeCount), note: "On a free plan" },
              ]}
            />
            <ChartCard
              title="By category"
              description="Monthly cost in USD"
              isEmpty={data.totals.byCategory.length === 0}
              emptyMessage="Nothing to chart yet."
              palette={palette}
            >
              <DonutChart
                data={data.totals.byCategory.map((c) => ({ name: c.label, value: c.monthly }))}
                centerLabel="a month"
                centerValue={hide(formatUsd(data.totals.monthlyUsd))}
                format={(v) => formatUsd(v)}
                palette={palette}
              />
            </ChartCard>
            {data.items.length === 0 ? (
              <Card>
                <EmptyState icon="layers" title="No integrations yet" detail={`Load the starter list of ${SEED_INTEGRATIONS.length} known tools, then edit or remove any of them.`} />
                <Button sends kind="secondary" label="Load the starter list" loading={seed.isPending} onPress={() => seed.mutate()} />
              </Card>
            ) : (
              <>
                <SectionLabel title="Everything we pay for" />
                <SearchBox value={text} onChange={setText} placeholder="Search integrations">
                  {selection.active ? null : exportButton}
                </SearchBox>
                <FilterMenus
                  menus={[
                    { label: "Category", options: CATEGORIES.map((c) => ({ value: c.value, label: c.label })), value: category, onChange: setCategory },
                    { label: "Status", options: STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] ?? s })), value: status, onChange: setStatus },
                  ]}
                />
                {selection.active ? (
                  <PickedBar count={selection.ids.size} onClear={selection.clear}>
                    {exportButton}
                  </PickedBar>
                ) : null}
                <Card flush>
                  {items.length === 0 ? <EmptyState icon="search" title="No matches" detail="Try other words, or clear a filter." /> : null}
                  <Divided>
                    {items.map((item) => (
                      <SelectableRow key={item.id} id={item.id} selection={selection}>
                        <ListRow
                          title={item.name}
                          subtitle={[CATEGORY_LABEL[item.category] ?? item.category, item.plan, item.status === "active" ? null : (STATUS_LABEL[item.status] ?? item.status)]
                            .filter(Boolean)
                            .join(" · ")}
                          amount={item.billing_cycle === "free" ? "Free" : `${formatUsd(monthlyUsd(item), true)}/mo`}
                          onPress={() => (selection.active ? selection.toggle(item.id) : open(item))}
                          onLongPress={() => selection.toggle(item.id)}
                        />
                      </SelectableRow>
                    ))}
                  </Divided>
                </Card>
              </>
            )}
          </>
        ) : query.isError ? (
          <LoadError message={formatOpsError(query.error, API_URL)} onRetry={() => void query.refetch()} />
        ) : (
          <>
            <KpiStripSkeleton palette={palette} />
            <ChartSkeleton palette={palette} />
            <Card flush>
              <SkeletonRows count={5} />
            </Card>
          </>
        )}
      </Screen>
      <IntegrationSheet visible={sheetOpen} integration={editing} onClose={() => setSheetOpen(false)} />
    </>
  )
}
