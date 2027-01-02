import { useLocalSearchParams } from "expo-router"
import { useState } from "react"
import { View } from "react-native"
import { Button, Card, Chip, EmptyState, IconButton, LoadError, Notice, Screen, Sheet, Text, TourTarget, type, useUi } from "@workspace/mobile-ui"
import {
  AD_FORMATS,
  CUSTOMER_VIEW_FILTERS,
  DAYPARTS,
  DAYPART_LABELS,
  REPORT_MARKETS,
  exportFileName,
  formatLabel,
  readReportView,
  reportDroppedNote,
  sameFilters,
  type ListFilters,
  type SavedViewDto,
} from "@workspace/ops-contracts"
import { reportPath, type RangeParams, type ReportFilterParams } from "@workspace/ops-contracts/customer-paths"

import { SkeletonReport } from "@/components/app/skeleton"
import { MeasurementRow } from "@/components/reports/parts"
import { SavedViewsSheet } from "@/components/reports/saved-views-sheet"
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
import { useSavedViews } from "@/lib/use-saved-views"

const TABS = [
  { value: "overview", label: "Overview" },
  { value: "delivery", label: "Delivery" },
  { value: "audience", label: "Audience" },
  { value: "spend", label: "Spend" },
  { value: "campaigns", label: "Campaigns" },
] as const
type Tab = (typeof TABS)[number]["value"]
const asTab = (value: string | undefined) => TABS.find((t) => t.value === value)?.value ?? "overview"

const filtersOf = ({ campaign, market, format, daypart }: ListFilters): ReportFilterParams => ({ campaign, market, format, daypart })

/** Every choice written out, so leaving one at its usual value still counts as choosing it. */
function inFull(tab: string, { range, from, to }: RangeParams, filters: ReportFilterParams): ListFilters {
  const all = { tab, ...(from && to ? { from, to } : { range: range ?? "30d" }), ...filters }
  return Object.fromEntries(Object.entries(all).filter((entry): entry is [string, string] => Boolean(entry[1])))
}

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

/**
 * Same five tabs, filters, saved views and permissions as the web's /reports. Only the open tab is fetched. A choice
 * that doesn't work here (a campaign of another organization) is left out and named, never sent on.
 */
export default function ReportsScreen() {
  const params = useLocalSearchParams<Record<string, string>>()
  const { can, isLoading: orgLoading } = useOrgPermissions()
  const canRead = can("reports:read")
  const canSeeMoney = can("billing:read")
  const [linked] = useState(() =>
    readReportView(Object.fromEntries(CUSTOMER_VIEW_FILTERS.reports.flatMap((key) => (params[key] ? [[key, params[key]]] : []))), null),
  )
  const [tab, setTab] = useState<Tab>(asTab(linked.query.tab))
  const period = usePeriod("30d", undefined, linked.query)
  const [chosen, setChosen] = useState<ReportFilterParams>(filtersOf(linked.query))
  const [choosing, setChoosing] = useState(false)
  const [viewsOpen, setViewsOpen] = useState(false)
  /** Nothing linked to or chosen yet: the only time the default view opens by itself. */
  const [bare, setBare] = useState(Object.keys(linked.query).length + linked.dropped.length === 0)
  const campaignQuery = useCampaigns()
  const campaignList = campaignQuery.data ?? []
  const download = useDownloadFile()

  // What was asked for, then without what doesn't work here.
  const asked = inFull(tab, period.range, chosen)
  const notListed = Boolean(chosen.campaign) && !campaignList.some((c) => String(c.id) === chosen.campaign)
  // A list still loading, or one kept from an earlier visit, can't say yet that a campaign isn't there.
  const checking = notListed && campaignQuery.isFetching && !campaignQuery.isFetchedAfterMount
  const read = readReportView(asked, checking || !campaignQuery.data ? null : campaignList.map((c) => c.id))
  const filters = filtersOf(read.query)
  const { range } = period
  const shown = inFull(tab, range, filters)

  const saved = useSavedViews("reports", { enabled: canRead })
  /** What the link or view just opened held that doesn't work, for as long as the rest of it is on screen. */
  const [opened, setOpened] = useState({ query: asked, dropped: linked.dropped })
  const viewInFull = ({ query }: { query: ListFilters }) => inFull(asTab(query.tab), query, filtersOf(query))
  function openSaved(view: SavedViewDto) {
    const wanted = readReportView(view.query, null)
    setTab(asTab(wanted.query.tab))
    period.open(wanted.query)
    setChosen(filtersOf(wanted.query))
    setOpened({ query: viewInFull(wanted), dropped: wanted.dropped })
  }
  const usual = saved.views.find((view) => view.isDefault)
  if (bare && usual) {
    setBare(false)
    openSaved(usual)
  }
  const droppedNote = reportDroppedNote([...new Set([...read.dropped, ...(sameFilters(opened.query, asked) ? opened.dropped : [])])])

  const ready = canRead && !checking
  const on = (name: Tab) => ({ enabled: ready && tab === name && (name !== "spend" || canSeeMoney) })
  // Overview also says how the figures were measured, for every tab.
  const overview = useReportOverview(range, filters, { enabled: ready })
  const delivery = useReportDelivery(range, filters, on("delivery"))
  const audience = useReportAudience(range, filters, on("audience"))
  const spend = useReportSpend(range, filters, on("spend"))
  const campaigns = useReportCampaigns(range, filters, on("campaigns"))
  const open = { overview, delivery, audience, spend, campaigns }[tab]

  const set = (key: keyof ReportFilterParams) => (value: string | undefined) => setChosen((f) => ({ ...f, [key]: value }))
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
    if (tab === "campaigns" && campaigns.data) return <CampaignsTab rows={campaigns.data.items} canSeeMoney={canSeeMoney} />
    return <SkeletonReport tab={tab} />
  }

  return (
    <>
      <Screen refreshing={open.isRefetching} onRefresh={() => void open.refetch()}>
        <TourTarget id="reports-tabs">
          <ChipRow
            items={TABS}
            value={tab}
            onChange={(next) => {
              setBare(false)
              setTab(next)
            }}
          />
        </TourTarget>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <TourTarget id="reports-filter" style={{ flex: 1 }}>
            <Button
              kind="secondary"
              size="medium"
              icon="sliders"
              label={[period.label, ...(active.length ? active : ["Everything"])].join(" · ")}
              onPress={() => {
                setBare(false)
                setChoosing(true)
              }}
            />
          </TourTarget>
          <IconButton
            icon="bookmark"
            label="Saved views"
            size={44}
            onPress={() => {
              setBare(false)
              setViewsOpen(true)
            }}
          />
        </View>
        {droppedNote ? (
          <Notice tone="review" title={droppedNote}>
            <Button
              kind="text"
              size="medium"
              label="OK"
              style={{ alignSelf: "flex-start", paddingHorizontal: 0 }}
              onPress={() => {
                setChosen(filters)
                setOpened({ query: shown, dropped: [] })
              }}
            />
          </Notice>
        ) : null}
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
            {active.length ? <Button kind="text" label="Clear filters" onPress={() => setChosen({})} /> : null}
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
      {viewsOpen ? (
        <SavedViewsSheet
          saved={saved}
          shown={checking ? null : shown}
          isOpen={(view) => sameFilters(viewInFull(readReportView(view.query, null)), shown)}
          onOpen={(view) => {
            openSaved(view)
            setViewsOpen(false)
          }}
          onClose={() => setViewsOpen(false)}
        />
      ) : null}
    </>
  )
}
