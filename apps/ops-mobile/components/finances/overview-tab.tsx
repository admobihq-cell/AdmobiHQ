import { ChartCard, ChartSkeleton, DonutChart, RankBars, RangeToolbar, StackedBars, TrendChart } from "@workspace/mobile-charts"
import { BigAmount, Bone, Button, Card, Divided, Row, SavedNote, Skeleton, Text, TourTarget, radii, useHideAmounts, useServiceState, useUi, type as typeScale } from "@workspace/mobile-ui"
import {
  LEDGER_KIND_LABEL,
  NO_LEDGER,
  financeFlow,
  formatCompact,
  formatKes,
  formatRelativeTime,
  monthLabel,
  netMarginNote,
  revenueKeptNote,
  type AttentionItemDto,
  type DateRangeKey,
  type Delta,
} from "@workspace/ops-contracts"
import { useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"

import { SectionLabel } from "@/components/app/section-label"
import { MoneyScroll } from "@/components/finances/parts"
import { RefundSheet } from "@/components/finances/refund-sheet"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { SkeletonStatGrid, StatCard, StatGrid } from "@/components/ui/stat-card"
import { useChartPalette } from "@/lib/chart-palette"
import { formatOpsError } from "@/lib/format-error"
import { API_URL } from "@/lib/ops-client"
import {
  useFinanceAttention,
  useFinanceLedger,
  useFinanceOverview,
  useFinanceWallets,
  usePaystackBalance,
  usePaystackSummary,
  useRecordOptions,
} from "@/lib/use-finance"

const versus = (delta: Delta) =>
  delta.change === null || delta.change === undefined ? undefined : `${delta.change >= 0 ? "Up" : "Down"} ${Math.abs(Math.round(delta.change))}% on before`

/** Where each kind of problem is dealt with. */
const FIX: Record<AttentionItemDto["kind"], "payouts" | "ledger" | "paystack"> = {
  payout: "payouts",
  amount_mismatch: "paystack",
  stale_payment: "paystack",
  refund: "paystack",
}

/** What's held, what's in Paystack and what needs a person, then the period's figures. */
export function OverviewTab({ range, onRange, onOpen }: { range: DateRangeKey; onRange: (range: DateRangeKey) => void; onOpen: (tab: "payouts" | "ledger" | "paystack") => void }) {
  const { hideAll } = useHideAmounts()
  const ui = useUi()
  const palette = useChartPalette()
  const router = useRouter()
  const overview = useFinanceOverview(range)
  const wallets = useFinanceWallets()
  const attention = useFinanceAttention()
  const recent = useFinanceLedger("30d")
  const options = useRecordOptions()
  const balance = usePaystackBalance()
  const summary = usePaystackSummary("30d")
  const [refunding, setRefunding] = useState(false)
  // Only Paystack's fault while our own API answers.
  const out = useServiceState() !== "up"
  const noPaystack = !out ? "Can't reach Paystack" : "Couldn't refresh"

  const data = overview.data
  // The web draws this as a flow. Its last column holds the same figures: what the revenue paid for, and what was left.
  const spentOn = data ? financeFlow(data) : null
  const revenueWent = (spentOn?.nodes ?? []).flatMap((node, i) =>
    node.column === 2 ? [{ name: node.name, value: spentOn!.links.filter((link) => link.target === i).reduce((sum, link) => sum + link.value, 0) }] : [],
  )
  // An overview saved before this existed has no trend.
  const trend = data?.trend ?? { granularity: "day" as const, points: [] }
  const committed = wallets.data?.reduce((sum, wallet) => sum + wallet.committedKes, 0)
  const figure = (value: number | undefined, query: { isError: boolean }) => (value === undefined ? (query.isError ? "—" : "…") : formatKes(value))

  return (
    <MoneyScroll>
      <SavedNote queries={[overview, wallets, balance, summary, attention, recent]} />
      {data ? (
        <View style={{ backgroundColor: ui.money, borderRadius: radii.card, padding: 16, gap: 4 }}>
          <Text style={{ ...typeScale.meta, fontWeight: "600", color: ui.onMoneyMuted }}>Advertiser wallets · total</Text>
          <View style={{ alignItems: "flex-start" }}>
            <BigAmount value={data.fundsHeldKes} onMoney />
          </View>
          <Text style={{ ...typeScale.meta, color: ui.onMoneyMuted }}>
            {committed === undefined ? "Owed to advertisers, not revenue" : `${formatKes(committed)} of it held for booked campaigns`}
          </Text>
        </View>
      ) : overview.isError ? null : (
        <Skeleton>
          <Bone h={132} r={radii.card} />
        </Skeleton>
      )}
      <StatGrid>
        <StatCard label="Paystack balance" value={figure(balance.data?.balanceKes, balance)} note={balance.isError ? noPaystack : "For driver payouts"} />
        <StatCard label="Waiting to settle" value={figure(summary.data?.waitingToSettleKes, summary)} note={summary.isError ? noPaystack : "From Paystack"} />
      </StatGrid>
      <TourTarget id="money-actions" style={{ flexDirection: "row", gap: 8 }}>
        <Button size="medium" label="New payout run" onPress={() => router.push("/(ops)/finances/payout-run")} />
        <Button size="medium" kind="secondary" label="Refund" disabled={!options.data} onPress={() => setRefunding(true)} />
      </TourTarget>

      <SectionLabel title="Needs attention" />
      {attention.isError ? (
        <ApiErrorBanner message={formatOpsError(attention.error, API_URL)} onRetry={() => void attention.refetch()} />
      ) : attention.data?.length === 0 ? (
        <Text style={{ ...typeScale.body, color: ui.muted }}>{out ? "We can't check right now." : "Nothing right now."}</Text>
      ) : attention.data ? (
        <Card flush>
          <Divided inset={62}>
            {attention.data.map((item, i) => (
              <Row
                key={i}
                icon={item.kind === "stale_payment" ? "clock" : "alert-circle"}
                tone={item.kind === "stale_payment" ? "review" : "bad"}
                title={item.label}
                detail={`${formatKes(item.amountKes)} · ${item.detail}`}
                onPress={() => onOpen(FIX[item.kind])}
              />
            ))}
          </Divided>
        </Card>
      ) : (
        <Skeleton>
          <Bone h={112} r={radii.card} />
        </Skeleton>
      )}

      {recent.data?.rows.length ? (
        <>
          <SectionLabel title="Recent" />
          <Card flush>
            <Divided inset={62}>
              {recent.data.rows.slice(0, 3).map((row) => (
                <Row
                  key={row.id}
                  icon={row.amountKes < 0 ? "arrow-up-right" : "arrow-down-left"}
                  tone={row.amountKes < 0 ? "neutral" : "good"}
                  title={`${LEDGER_KIND_LABEL[row.kind] ?? row.kind} · ${row.orgName}`}
                  detail={formatRelativeTime(row.occurredAt)}
                  value={hideAll(`${row.amountKes > 0 ? "+" : "−"}${Math.abs(row.amountKes).toLocaleString("en-KE")}`)}
                  onPress={() => onOpen("ledger")}
                />
              ))}
            </Divided>
          </Card>
        </>
      ) : null}

      <SectionLabel title="In this period">
        <RangeToolbar value={range} onChange={onRange} />
      </SectionLabel>
      {overview.isError ? <ApiErrorBanner message={formatOpsError(overview.error, API_URL)} onRetry={() => void overview.refetch()} /> : null}
      {data ? (
        <>
          <StatGrid>
            <StatCard tone="ink" label="Revenue" value={formatKes(data.revenue.current)} note={versus(data.revenue) ?? "Spend less refunds"} />
            <StatCard label="Money in" value={formatKes(data.moneyIn.current)} note={["Top-ups and online invoices", versus(data.moneyIn)].filter(Boolean).join(". ")} />
            <StatCard label="Driver payouts" value={formatKes(data.payoutsKes)} note="Settled" />
            <StatCard label="Tools and fees" value={formatKes(data.toolCostsKes + data.feesKes)} note={`${formatKes(data.feesKes)} is Paystack fees`} />
            {/* An overview saved before invoices could be paid online has no such figure. */}
            {(data.invoiceFeesKes ?? 0) > 0 ? (
              <StatCard label="Invoice fees" value={formatKes(data.invoiceFeesKes)} note="Paystack fees, not in net margin" />
            ) : null}
            <StatCard label="Net margin" value={formatKes(data.netMarginKes)} note={netMarginNote(data.netMarginKes, data.revenue.current)} />
          </StatGrid>
          <Text style={{ ...typeScale.meta, color: ui.muted }}>
            Net margin is revenue less driver payouts, Paystack fees and tools. Tools are today&rsquo;s monthly cost scaled to the period.
          </Text>
          <ChartCard
            title={trend.granularity === "month" ? "Revenue by month" : "Revenue by day"}
            description="Spend less refunds"
            isEmpty={trend.points.every((point) => point.revenue === 0)}
            emptyMessage={NO_LEDGER}
            palette={palette}
          >
            {trend.granularity === "month" ? (
              <StackedBars
                bars={trend.points.map((point) => ({ label: monthLabel(point.day), segments: [{ key: "revenue", value: point.revenue }] }))}
                keys={[{ key: "revenue", label: "Revenue" }]}
                format={formatKes}
                palette={palette}
              />
            ) : (
              <TrendChart points={trend.points} series={[{ key: "revenue", label: "Revenue", format: formatKes }]} palette={palette} />
            )}
          </ChartCard>
          <ChartCard
            title="Where revenue went"
            description="What it paid for, and what was left"
            takeaway={revenueKeptNote(data.revenue.current, data.payoutsKes + data.feesKes + data.toolCostsKes)}
            isEmpty={revenueWent.length === 0}
            emptyMessage={NO_LEDGER}
            palette={palette}
          >
            <RankBars data={revenueWent} format={formatKes} palette={palette} />
          </ChartCard>
          <ChartCard title="Money in and out" description="Top-ups and invoices paid online, against spend and refunds, by month" isEmpty={data.moneyInOut.length === 0} emptyMessage={NO_LEDGER} palette={palette}>
            <StackedBars
              bars={data.moneyInOut.map((month) => ({
                label: monthLabel(month.period),
                segments: [
                  { key: "in", value: month.inKes },
                  { key: "out", value: month.outKes },
                ],
              }))}
              keys={[
                { key: "in", label: "Money in" },
                { key: "out", label: "Spend and refunds" },
              ]}
              format={(value) => hideAll(formatCompact(value))}
              palette={palette}
            />
          </ChartCard>
          <ChartCard title="Revenue by category" description="Where it came from" isEmpty={data.revenueByCategory.length === 0} emptyMessage={NO_LEDGER} palette={palette}>
            <DonutChart data={data.revenueByCategory} centerLabel="Revenue" centerValue={hideAll(formatCompact(data.revenue.current))} format={formatKes} palette={palette} />
          </ChartCard>
          <ChartCard title="Revenue by market" description="The market of the campaign that was charged" isEmpty={data.revenueByMarket.length === 0} emptyMessage={NO_LEDGER} palette={palette}>
            <RankBars data={data.revenueByMarket} format={formatKes} palette={palette} />
          </ChartCard>
        </>
      ) : overview.isError ? null : (
        <>
          <SkeletonStatGrid count={5} />
          <ChartSkeleton palette={palette} />
        </>
      )}
      <RefundSheet visible={refunding} onClose={() => setRefunding(false)} orgs={options.data?.orgs ?? []} />
    </MoneyScroll>
  )
}
