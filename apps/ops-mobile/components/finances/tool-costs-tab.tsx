import { ChartCard, ChartSkeleton, RankBars } from "@workspace/mobile-charts"
import { Button, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { formatKes } from "@workspace/ops-contracts"
import { CATEGORY_LABEL, RATES_AS_OF, USD_KES } from "@workspace/ops-contracts/integration-costs"
import { useRouter } from "expo-router"

import { MoneyScroll } from "@/components/finances/parts"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { SkeletonStatGrid, StatCard, StatGrid } from "@/components/ui/stat-card"
import { useChartPalette } from "@/lib/chart-palette"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsAccess } from "@/lib/ops-client"
import { useToolCosts } from "@/lib/use-finance"

/** What the tools cost each month. Admins edit the list itself under Integrations. */
export function ToolCostsTab() {
  const ui = useUi()
  const palette = useChartPalette()
  const router = useRouter()
  const { role } = useOpsAccess()
  const costs = useToolCosts()
  const data = costs.data
  return (
    <MoneyScroll>
      {costs.isError ? <ApiErrorBanner message={formatOpsError(costs.error, API_URL)} onRetry={() => void costs.refetch()} /> : null}
      {data ? (
        <>
          <StatGrid>
            <StatCard tone="ink" label="A month" value={formatKes(data.monthlyKes)} note={`${data.activeCount} tools`} />
            <StatCard label="A year" value={formatKes(data.monthlyKes * 12)} note="At today's rate" />
          </StatGrid>
          <ChartCard title="By category" description="KES a month" isEmpty={data.byCategory.length === 0} emptyMessage="Add tools under Integrations to see their cost here." palette={palette}>
            <RankBars data={data.byCategory.map((c) => ({ ...c, name: CATEGORY_LABEL[c.name] ?? c.name }))} format={formatKes} palette={palette} />
          </ChartCard>
          <Text style={{ ...typeScale.meta, color: ui.muted }}>
            Free and pay-as-you-go tools count as zero, and cancelled ones are left out. Dollars are KES {USD_KES}, as of {RATES_AS_OF}.
          </Text>
          {role === "admin" ? <Button size="medium" kind="secondary" label="Edit the list" onPress={() => router.push("/(ops)/settings/integrations")} /> : null}
        </>
      ) : costs.isError ? null : (
        <>
          <SkeletonStatGrid count={2} />
          <ChartSkeleton palette={palette} />
        </>
      )}
    </MoneyScroll>
  )
}
