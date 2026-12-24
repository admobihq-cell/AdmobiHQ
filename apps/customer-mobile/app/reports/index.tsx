import { useLocalSearchParams } from "expo-router"
import { useState } from "react"
import { View } from "react-native"
import { Button, Card, Chip, EmptyState, LoadError, Screen, Sheet, Text, TourTarget, type, useUi } from "@workspace/mobile-ui"
import {
  AD_FORMATS,
  DAYPARTS,
  DAYPART_LABELS,
  REPORT_MARKETS,
  exportFileName,
  formatLabel,
} from "@workspace/ops-contracts"
import { reportPath, type ReportFilterParams } from "@workspace/ops-contracts/customer-paths"

import { SkeletonReport } from "@/components/app/skeleton"
import { MeasurementRow } from "@/components/reports/parts"
import { AudienceTab, CampaignsTab, DeliveryTab, OverviewTab, SpendTab } from "@/components/reports/tabs"
import { usePeriod } from "@/components/reports/use-period"
import { ChipRow } from "@/components/ui/chip-row"
import { FORMAT_NAMES } from "@/lib/campaign-view"
import {
  useReportAudience,
  useReportCampaigns,
  useReportDelivery,
  useReportOverview,
  useReportSpend,
} from "@/lib/use-analytics"
import { formatCampaignError, useCampaigns, useDownloadFile } from "@/lib/use-campaigns"
import { useOrgPermissions } from "@/lib/use-org"

const TABS = [
  { value: "overview", label: "Overview" },
  { value: "delivery", label: "Delivery" },
  { value: "audience", label: "Audience" },
  { value: "spend", label: "Spend" },
  { value: "campaigns", label: "Campaigns" },
] as const
type Tab = (typeof TABS)[number]["value"]

function FilterGroup({
  title,
  options,
  value,
  onChange,
}: {
  title: string
  options: { value: string; label: string }[]
  value: string | undefined
  onChange: (value: string | undefined) => void
}) {
  const ui = useUi()
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ ...type.label, color: ui.muted }}>{title}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Chip check label="All" selected={!value} onPress={() => onChange(undefined)} />
        {options.map((o) => (
          <Chip check key={o.value} label={o.label} selected={value === o.value} onPress={() => onChange(o.value)} />
        ))}
      </View>
    </View>
  )
}

/** Same five tabs, filters and permissions as the web's /reports. Only the open tab is fetched. */
export default function ReportsScreen() {
  const params = useLocalSearchParams<{ tab?: string }>()
  const { can, isLoading: orgLoading } = useOrgPermissions()
  const canRead = can("reports:read")
  const canSeeMoney = can("billing:read")
  const [tab, setTab] = useState<Tab>(TABS.find((t) => t.value === params.tab)?.value ?? "overview")
  const period = usePeriod("30d")
  const [filters, setFilters] = useState<ReportFilterParams>({})
  const [choosing, setChoosing] = useState(false)
  const campaignList = useCampaigns().data ?? []
  const download = useDownloadFile()

  const { range } = period
  const on = (name: Tab) => ({ enabled: canRead && tab === name && (name !== "spend" || canSeeMoney) })
  // Overview also says how the figures were measured, for every tab.
  const overview = useReportOverview(range, filters, { enabled: canRead })
  const delivery = useReportDelivery(range, filters, on("delivery"))
  const audience = useReportAudience(range, filters, on("audience"))
  const spend = useReportSpend(range, filters, on("spend"))
  const campaigns = useReportCampaigns(range, filters, on("campaigns"))
  const open = { overview, delivery, audience, spend, campaigns }[tab]

  const set = (key: keyof ReportFilterParams) => (value: string | undefined) => setFilters((f) => ({ ...f, [key]: value }))
  const active = [
    filters.campaign ? (campaignList.find((c) => String(c.id) === filters.campaign)?.name ?? "One campaign") : null,
    filters.market,
    filters.format ? (FORMAT_NAMES[filters.format] ?? formatLabel(filters.format)) : null,
    filters.daypart ? DAYPART_LABELS[filters.daypart as (typeof DAYPARTS)[number]] : null,
  ].filter(Boolean)

  if (!orgLoading && !canRead) {
    return (
      <Screen>
        <Card>
          <EmptyState icon="lock" title="No report access" detail="Ask your account owner for report access." />
        </Card>
      </Screen>
    )
  }

  function body() {
    if (tab === "spend" && !canSeeMoney && !orgLoading) {
      return (
        <Card>
          <EmptyState icon="lock" title="No billing access" detail="Ask your account owner for billing access." />
        </Card>
      )
    }
    if (open.isError) return <LoadError message={formatCampaignError(open.error)} onRetry={() => void open.refetch()} />
    if (tab === "overview" && overview.data) return <OverviewTab report={overview.data} canSeeMoney={canSeeMoney} />
    if (tab === "delivery" && delivery.data) return <DeliveryTab report={delivery.data} />
    if (tab === "audience" && audience.data) return <AudienceTab report={audience.data} />
    if (tab === "spend" && spend.data) return <SpendTab report={spend.data} />
    if (tab === "campaigns" && campaigns.data) return <CampaignsTab rows={campaigns.data.items} />
    return <SkeletonReport tab={tab} />
  }

  return (
    <>
      <Screen refreshing={open.isRefetching} onRefresh={() => void open.refetch()}>
        <TourTarget id="reports-tabs">
          <ChipRow items={TABS} value={tab} onChange={setTab} />
        </TourTarget>
        <TourTarget id="reports-filter">
          <Button
            kind="secondary"
            size="medium"
            icon="sliders"
            label={[period.label, ...(active.length ? active : ["Everything"])].join(" · ")}
            onPress={() => setChoosing(true)}
          />
        </TourTarget>
        {body()}
        {overview.data ? <MeasurementRow level={overview.data.measurementLevel} /> : null}
        {(tab === "delivery" || tab === "campaigns") && open.data ? (
          <>
            {download.error ? <LoadError message={formatCampaignError(download.error)} /> : null}
            <Button
              kind="secondary"
              icon="download"
              label="Export as CSV"
              loading={download.isPending}
              onPress={() =>
                download.mutate({
                  path: reportPath(tab, range, filters, true),
                  filename: exportFileName(tab === "delivery" ? "delivery log" : "campaign report", null, "csv"),
                })
              }
            />
          </>
        ) : null}
      </Screen>

      <Sheet
        visible={choosing && !period.picking}
        onClose={() => setChoosing(false)}
        title="Period and filters"
        footer={
          <>
            <Button label="Show report" onPress={() => setChoosing(false)} />
            {active.length ? <Button kind="text" label="Clear filters" onPress={() => setFilters({})} /> : null}
          </>
        }
      >
        <View style={{ gap: 8 }}>
          <Text style={type.label}>Period</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {period.options.map((r) => (
              <Chip check key={r.value} label={r.label} selected={period.value === r.value} onPress={() => period.select(r.value)} />
            ))}
          </View>
        </View>
        <FilterGroup
          title="Campaign"
          value={filters.campaign}
          onChange={set("campaign")}
          options={campaignList.map((c) => ({ value: String(c.id), label: c.name }))}
        />
        <FilterGroup title="Area" value={filters.market} onChange={set("market")} options={REPORT_MARKETS.map((m) => ({ value: m, label: m }))} />
        <FilterGroup title="Format" value={filters.format} onChange={set("format")} options={AD_FORMATS.map((f) => ({ value: f, label: FORMAT_NAMES[f] ?? formatLabel(f) }))} />
        <FilterGroup
          title="Time of day"
          value={filters.daypart}
          onChange={set("daypart")}
          options={DAYPARTS.map((d) => ({ value: d, label: DAYPART_LABELS[d] }))}
        />
      </Sheet>
      {period.calendar}
    </>
  )
}
