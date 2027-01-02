import { useQuery } from "@tanstack/react-query"
import { DonutChart, RangeToolbar, TrendChart } from "@workspace/mobile-charts"
import {
  Button,
  Card,
  CardHeader,
  Divided,
  EmptyState,
  LoadError,
  Row,
  SavedNote,
  Screen,
  Segmented,
  SkeletonChart,
  SkeletonRows,
  Text,
  TourTarget,
  type as typeScale,
  useServiceState,
  useUi,
  AmountsToggle,
} from "@workspace/mobile-ui"
import { OVERVIEW_FORMS, foldOther, formatKes, scopeSubmissions, type DateRangeKey, type OverviewForm } from "@workspace/ops-contracts"
import { useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"

import { DashboardBanner } from "@/components/app/dashboard-banner"
import { FabMenu } from "@/components/app/fab-menu"
import { SectionLabel } from "@/components/app/section-label"
import { PauseStrip } from "@/components/settings/pause-strip"
import { SkeletonStatGrid, StatCard, StatGrid } from "@/components/ui/stat-card"
import { useDashboardStats } from "@/hooks/use-dashboard-stats"
import { useRecentActivity } from "@/hooks/use-recent-activity"
import { useChartPalette } from "@/lib/chart-palette"
import { formatOpsError } from "@/lib/format-error"
import { useOpenHref } from "@/lib/open-href"
import { API_URL, useCan, useOpsAccess, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { ago } from "@/lib/respond"
import { sentence } from "@/lib/sentence"
import { useFinanceOverview, useFinancePayouts, usePaystackBalance } from "@/lib/use-finance"
import { useNeedsYou } from "@/lib/use-needs-you"
import { usePauses } from "@/lib/use-pauses"
import { useStaff } from "@/lib/use-staff"

const IN_RANGE: Record<DateRangeKey, string> = { "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days", all: "All time" }
const FORM_LABEL: Record<OverviewForm, string> = { leads: "Campaign leads", fleet: "Fleet partners", drivers: "Drivers", waitlist: "Waitlist", mediaKit: "Media kit" }
const FORM_HREF: Record<OverviewForm, string> = { leads: "/leads", fleet: "/fleet", drivers: "/drivers", waitlist: "/waitlist", mediaKit: "/media-kit" }

function greeting(): string {
  const hour = new Date().getHours()
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"
}

/**
 * What's waiting, then the figures for whatever this person's role covers. Every block below is built
 * from their permissions, so nobody asks for (or sees an error about) something they may not read.
 */
export default function OverviewScreen() {
  usePageHeader("Overview")
  const can = useCan()
  const { loading: roleLoading } = useOpsAccess()
  const open = useOpenHref()
  const { firstName } = useStaff()
  const needs = useNeedsYou()
  const pauses = usePauses()
  const [range, setRange] = useState<DateRangeKey>("30d")
  const finances = can(["finances"])
  const campaigns = can(["campaigns"])
  const forms = OVERVIEW_FORMS.some((f) => can([f.permission]))
  const stats = useDashboardStats(range, forms)
  const recent = useRecentActivity()

  // During an outage one message speaks for every block that has nothing to show.
  const out = useServiceState() !== "up"
  const nothing = out && Boolean(needs.error) && needs.groups.length === 0
  const noStats = forms && Boolean(stats.error) && !stats.stats
  const blocks = [
    forms ? <Submissions key="forms" stats={stats} range={range} quiet={nothing} /> : null,
    campaigns || finances ? <CampaignsAndMoney key="money" range={range} campaigns={campaigns} finances={finances} alone={!forms} quiet={nothing || (out && noStats)} /> : null,
    can(["support"]) && !forms && !finances ? <Cases key="cases" range={range} quiet={nothing} /> : null,
  ].filter(Boolean)

  return (
    <View style={{ flex: 1 }}>
      <Screen
        refreshing={needs.refreshing || stats.refreshing}
        onRefresh={() => {
          needs.refetch()
          if (pauses.isEnabled) void pauses.refetch()
          stats.refetch()
          recent.refetch()
        }}
      >
        <TourTarget id="dashboard-banner">
          <DashboardBanner
            eyebrow={greeting()}
            title={`Welcome back, ${firstName}`}
            description={needs.total === 0 && needs.loading ? "Checking what needs you…" : needs.total === 0 && (needs.error || needs.stale) ? undefined : needs.total === 0 ? (needs.groups.length > 0 ? "Nothing is waiting on you. What's new is below." : "Nothing needs you right now.") : `${needs.total} ${needs.total === 1 ? "thing needs" : "things need"} you today.`}
          />
        </TourTarget>

        <PauseStrip />
        <SavedNote queries={[...needs.queries, stats.query]} />

        {needs.error ? (
          <LoadError
            message={formatOpsError(needs.error, API_URL)}
            note={can(["safety"]) ? "New SOS reports may not show here." : undefined}
            saved={needs.groups.length > 0}
            onRetry={needs.refetch}
          />
        ) : null}
        {/* While only new enquiries have loaded, something urgent may still be on its way. */}
        {needs.loading && needs.total === 0 && !nothing ? (
          <Card flush>
            <SkeletonRows count={3} />
          </Card>
        ) : needs.groups.length > 0 ? (
          <Card flush>
            <CardHeader title="Needs you" detail="Most urgent first" />
            <Divided inset={62}>
              {needs.groups.slice(0, 4).map((group) => (
                <Row
                  key={group.key}
                  icon={group.icon}
                  tone={group.tone}
                  title={group.title}
                  detail={group.summary}
                  detailTone={group.key === "sos" ? "bad" : undefined}
                  onPress={() => open(group.items.length === 1 && group.count === 1 ? group.items[0]!.href : group.href)}
                />
              ))}
            </Divided>
            {needs.total > 1 || needs.groups.length > 4 ? <Button kind="text" size="medium" label={needs.total > 1 ? `See all ${needs.total}` : "See all"} onPress={() => open("/notifications")} /> : null}
          </Card>
        ) : null}

        {(blocks.length > 0 && !(nothing && noStats)) || roleLoading ? (
          <SectionLabel title="In this period">
            <RangeToolbar value={range} onChange={setRange} />
            {finances ? <AmountsToggle /> : null}
          </SectionLabel>
        ) : null}
        {roleLoading ? <SkeletonStatGrid count={4} /> : blocks}

        {recent.items.length > 0 ? (
          <>
            <SectionLabel title="Recent activity" />
            <Card flush>
              <Divided inset={62}>
                {recent.items.map((item) => (
                  <Row
                    key={item.key}
                    icon={item.icon}
                    title={item.title}
                    detail={item.detail}
                    trailing={<Meta text={ago(item.at)} />}
                    onPress={() => open(item.href)}
                  />
                ))}
              </Divided>
            </Card>
          </>
        ) : (recent.loading && !nothing) || roleLoading ? (
          <Card flush>
            <SkeletonRows count={3} end="time" />
          </Card>
        ) : null}
        {/* Room for the add button to sit clear of the last row. */}
        <View style={{ height: 48 }} />
      </Screen>
      <FabMenu />
    </View>
  )
}

function Meta({ text }: { text: string }) {
  const ui = useUi()
  return <Text style={{ ...typeScale.meta, color: ui.muted }}>{text}</Text>
}

function Submissions({ stats, range, quiet }: { stats: ReturnType<typeof useDashboardStats>; range: DateRangeKey; /** Something above already says nothing loaded. */ quiet: boolean }) {
  const can = useCan()
  const open = useOpenHref()
  const palette = useChartPalette()
  const [split, setSplit] = useState<"type" | "city">("type")
  const scope = scopeSubmissions(stats.stats?.overview ?? null, (p) => can([p]))

  if (stats.error && !stats.stats) return quiet ? null : <LoadError message={stats.error} onRetry={stats.refetch} />
  if (!scope) return <SkeletonStatGrid count={4} />

  // The timeline adds every form together, so it's only shown to someone who may open them all.
  const timeline = scope.forms.length === OVERVIEW_FORMS.length ? (stats.stats?.timeline ?? []) : []
  const byType = scope.byType.filter((t) => t.value > 0)
  const byCity = (scope.driversByCity ?? []).filter((t) => t.value > 0).map((t) => ({ ...t, name: sentence(t.name) }))
  const views = [byType.length > 1 ? "type" : null, byCity.length > 1 ? "city" : null].filter(Boolean)
  const shown = views.includes(split) ? split : views[0]
  const slices = foldOther(shown === "city" ? byCity : byType)

  return (
    <>
      <StatGrid>
        {scope.forms.length > 1 ? <StatCard label="Total submissions" value={scope.total.toLocaleString()} note={IN_RANGE[range]} tone="ink" /> : null}
        {scope.forms.map((f) => (
          <StatCard key={f.key} label={FORM_LABEL[f.key]} value={f.value.toLocaleString()} note={`View ${FORM_LABEL[f.key].toLowerCase()}`} onPress={() => open(FORM_HREF[f.key])} />
        ))}
      </StatGrid>
      {timeline.some((p) => p.count > 0) ? (
        <>
          <SectionLabel title="Activity" />
          <Card>
            <Meta text="Submissions per day" />
            <TrendChart points={timeline.map((p) => ({ day: p.day, count: p.count }))} series={[{ key: "count", label: "Submissions" }]} palette={palette} height={130} />
          </Card>
        </>
      ) : null}
      {slices.length > 1 ? (
        <>
          <SectionLabel title="Breakdown" />
          <Card>
            {views.length > 1 ? (
              <Segmented
                fill
                value={shown as "type" | "city"}
                onChange={setSplit}
                options={[
                  { value: "type", label: "By type" },
                  { value: "city", label: "Drivers by city" },
                ]}
              />
            ) : null}
            <DonutChart data={slices} palette={palette} centerLabel={shown === "city" ? "drivers" : "total"} />
          </Card>
        </>
      ) : null}
    </>
  )
}

function CampaignsAndMoney({ range, campaigns, finances, alone, quiet }: { range: DateRangeKey; campaigns: boolean; finances: boolean; alone: boolean; quiet: boolean }) {
  const client = useOpsClient()
  const router = useRouter()
  const open = useOpenHref()
  const palette = useChartPalette()
  const overview = useFinanceOverview(range)
  const payouts = useFinancePayouts("all")
  const balance = usePaystackBalance()
  const out = useServiceState() !== "up"
  const pipeline = useQuery({
    queryKey: ["ops-dashboards", "campaigns-pipeline", range],
    queryFn: () => client.dashboards.campaignsPipeline(range),
    enabled: campaigns,
  })
  const pending = payouts.data?.byStatus.find((s) => s.status === "pending")
  const failed = (campaigns && pipeline.isError && !pipeline.data) || (finances && overview.isError && !overview.data)
  if (failed) {
    if (quiet) return null
    return (
      <LoadError
        message="The campaign and money figures didn't load."
        onRetry={() => {
          if (campaigns) void pipeline.refetch()
          if (finances) void overview.refetch()
        }}
      />
    )
  }
  if ((campaigns && pipeline.isPending) || (finances && overview.isPending)) return <SkeletonStatGrid count={campaigns && finances ? 4 : 2} />

  const trend = overview.data?.trend.points ?? []
  const short = pending && balance.data && balance.data.balanceKes < pending.amountKes
  return (
    <>
      {alone && !campaigns ? null : <SectionLabel title={campaigns && finances ? "Campaigns and money" : campaigns ? "Campaigns" : "Money"} />}
      <SavedNote queries={[pipeline, overview, payouts, balance]} />
      <StatGrid>
        {campaigns ? <StatCard label="In review" value={pipeline.data?.inReview ?? null} note="Open queue" onPress={() => open("/campaigns")} /> : null}
        {campaigns ? <StatCard label="Live now" value={pipeline.data?.live ?? null} note="Running today" onPress={() => open("/dashboards/campaigns")} /> : null}
        {finances ? <StatCard tone="money" label="Wallet total" value={formatKes(overview.data?.fundsHeldKes)} note="Advertiser balances" onPress={() => open("/finances?tab=wallets")} /> : null}
        {finances ? (
          <StatCard tone="money" label="Payouts pending" value={payouts.data ? formatKes(pending?.amountKes ?? 0) : null} note={payouts.data ? `${pending?.count ?? 0} ${pending?.count === 1 ? "driver" : "drivers"}` : payouts.isError ? "Didn't load" : "Loading"} onPress={() => open("/finances?tab=payouts")} />
        ) : null}
        {finances && alone ? (
          <StatCard
            tone="money"
            label="Paystack balance"
            value={balance.data ? formatKes(balance.data.balanceKes) : null}
            note={balance.isError ? (out ? "Couldn't refresh" : "Paystack didn't answer") : short ? "Below pending payouts" : "For driver payouts"}
          />
        ) : null}
        {finances && alone ? <StatCard label="Collected" value={formatKes(overview.data?.moneyIn.current)} note={IN_RANGE[range]} /> : null}
        {finances && alone ? <StatCard label="Sent to drivers" value={formatKes(overview.data?.payoutsKes)} note={IN_RANGE[range]} /> : null}
        {finances && alone ? <StatCard label="Revenue" value={formatKes(overview.data?.revenue.current)} note={IN_RANGE[range]} /> : null}
      </StatGrid>
      {finances && alone && trend.some((p) => p.moneyIn > 0) ? (
        <Card>
          <Meta text="Money in" />
          <TrendChart points={trend} series={[{ key: "moneyIn", label: "Money in", format: formatKes }]} palette={palette} height={130} />
          <Button size="medium" kind="secondary" label="Open Money" onPress={() => router.navigate("/(ops)/finances")} />
        </Card>
      ) : null}
    </>
  )
}

function Cases({ range, quiet }: { range: DateRangeKey; quiet: boolean }) {
  const client = useOpsClient()
  const open = useOpenHref()
  const palette = useChartPalette()
  const query = useQuery({ queryKey: ["ops-dashboards", "support", range], queryFn: () => client.dashboards.support(range) })
  if (query.isError && !query.data) return quiet ? null : <LoadError message={formatOpsError(query.error, API_URL)} onRetry={() => void query.refetch()} />
  if (!query.data) {
    return (
      <>
        <SkeletonStatGrid count={3} />
        <SkeletonChart />
      </>
    )
  }
  const { openCases, urgentOpen, openedInRange, byCategory } = query.data
  return (
    <>
      <SavedNote queries={[query]} />
      <StatGrid>
        <StatCard tone="ink" label="Open cases" value={openCases} note="Open the queue" onPress={() => open("/respond")} />
        <StatCard label="Urgent" value={urgentOpen} note="Open now" />
        <StatCard label="New cases" value={openedInRange} note={IN_RANGE[range]} />
      </StatGrid>
      {byCategory.length > 1 ? (
        <Card>
          <Meta text="What people write about" />
          <DonutChart data={foldOther(byCategory.map((c) => ({ ...c, name: sentence(c.name) })))} palette={palette} centerLabel="cases" />
        </Card>
      ) : byCategory.length === 0 ? (
        <EmptyState icon="message-circle" title="No cases in this period" />
      ) : null}
    </>
  )
}
