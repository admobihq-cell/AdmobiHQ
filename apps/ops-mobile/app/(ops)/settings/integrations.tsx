import { useQuery } from "@tanstack/react-query"
import { ChartCard, ChartSkeleton, DonutChart, HeroMetric, KpiStrip, KpiStripSkeleton } from "@workspace/mobile-charts"
import { Button, Card, Divided, EmptyState, LoadError, Row, Screen, SkeletonRows, Text, type, useUi } from "@workspace/mobile-ui"
import type { IntegrationDto } from "@workspace/ops-contracts"
import {
  CATEGORY_LABEL,
  RATES_AS_OF,
  STATUS_LABEL,
  USD_KES,
  formatKes,
  formatUsd,
  monthlyUsd,
} from "@workspace/ops-contracts/integration-costs"
import { useState } from "react"

import { SectionLabel } from "@/components/app/section-label"
import { IntegrationSheet, integrationsKey } from "@/components/settings/integration-sheet"
import { useChartPalette } from "@/lib/chart-palette"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsAuthReady, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"

/**
 * The integrations ledger: every tool and subscription the company pays for, with the monthly USD and
 * KES totals the ops console shows (computed by the API with the console's own function). Ops admin only,
 * which `AccessGate` checks before this mounts.
 */
export default function IntegrationsScreen() {
  usePageHeader("Integrations")
  const ui = useUi()
  const palette = useChartPalette()
  const client = useOpsClient()
  const authReady = useOpsAuthReady()
  const [editing, setEditing] = useState<IntegrationDto | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const query = useQuery({ queryKey: integrationsKey, queryFn: () => client.integrations.list(), enabled: authReady })
  const { data } = query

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
                centerValue={formatUsd(data.totals.monthlyUsd)}
                format={(v) => formatUsd(v)}
                palette={palette}
              />
            </ChartCard>
            {data.items.length === 0 ? (
              <Card>
                <EmptyState icon="layers" title="No integrations yet" detail="Add the tools and subscriptions the company pays for." />
              </Card>
            ) : (
              <>
                <SectionLabel title="Everything we pay for" />
                <Card flush>
                  <Divided>
                    {data.items.map((item) => (
                      <Row
                        key={item.id}
                        title={item.name}
                        detail={[CATEGORY_LABEL[item.category] ?? item.category, item.plan, item.status === "active" ? null : (STATUS_LABEL[item.status] ?? item.status)]
                          .filter(Boolean)
                          .join(" · ")}
                        value={item.billing_cycle === "free" ? "Free" : `${formatUsd(monthlyUsd(item), true)}/mo`}
                        onPress={() => open(item)}
                      />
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
