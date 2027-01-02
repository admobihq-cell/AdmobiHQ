"use client"

import { useEffect, useState } from "react"
import {
  exportFileName,
  readReportView,
  reportDroppedNote,
  sameFilters,
  type ListFilters,
  type SavedViewDto,
} from "@workspace/ops-contracts"

import { ApiErrorBanner } from "@workspace/ui/components/api-error-banner"
import { Button } from "@workspace/ui/components/button"
import { Card, CardContent } from "@workspace/ui/components/card"
import { DashboardTabs } from "@workspace/ui/components/dashboard/dashboard-tabs"
import { DashboardToolbar } from "@workspace/ui/components/dashboard/dashboard-toolbar"
import { ToolbarSkeleton } from "@workspace/ui/components/dashboard/dashboard-skeletons"
import { SavedViewsMenu } from "@workspace/ui/components/saved-views"
import { ReportsTabSkeleton } from "@/components/skeletons/dashboard-skeletons"
import { AudienceTab } from "@/components/reports/audience-tab"
import { CampaignsTab } from "@/components/reports/campaigns-tab"
import { DeliveryTab } from "@/components/reports/delivery-tab"
import { HowWeEstimateSheet } from "@/components/reports/how-we-estimate-sheet"
import { MeasurementBadge } from "@/components/reports/measurement-badge"
import { ReportsOverviewTab } from "@/components/reports/overview-tab"
import {
  REPORT_FILTER_KEYS,
  ReportFilterFields,
  showingText,
} from "@/components/reports/report-filters"
import { SpendTab } from "@/components/reports/spend-tab"
import { reportPath, type RangeParams } from "@/lib/analytics-client"
import {
  useReportAudience,
  useReportCampaigns,
  useReportDelivery,
  useReportOverview,
  useReportSpend,
} from "@/lib/use-analytics"
import { useCampaigns, useDownloadPdf } from "@/lib/use-campaigns"
import { useDashboardParams } from "@/lib/use-dashboard-params"
import { useOrgPermissions } from "@/lib/use-org"
import { useSavedViews } from "@/lib/use-saved-views"

const TABS = [
  { value: "overview", label: "Overview" },
  { value: "delivery", label: "Delivery" },
  { value: "audience", label: "Audience" },
  { value: "spend", label: "Spend" },
  { value: "campaigns", label: "Campaigns" },
]

/** A view with every choice written out, so leaving one at its usual value still counts as choosing it. */
const inFull = (query: ListFilters): ListFilters => ({
  tab: "overview",
  ...(query.from ? {} : { range: "30d" }),
  ...query,
})

/**
 * Reports. Tab, range and filters live in the URL, and can be saved as a view. A choice that doesn't work here
 * (a campaign of another organization, a market we no longer sell) is left out and named, never sent on.
 * Without `reports:read` it shows a plain access message and makes no request. Money is hidden by the API, not
 * just here. Only the open tab's query runs, and the Spend query never runs without `billing:read`.
 */
export function ReportsView() {
  const { can, isLoading: orgLoading } = useOrgPermissions()
  const canRead = can("reports:read")
  const canSeeMoney = can("billing:read")
  const address = useDashboardParams("overview", REPORT_FILTER_KEYS, undefined, { hasDefaultView: true })
  const { setTab, setRange, setFilter, clearFilters, bare, openView } = address
  const [explainOpen, setExplainOpen] = useState(false)
  const campaignQuery = useCampaigns()
  const campaignList = campaignQuery.data ?? []
  const download = useDownloadPdf()

  // As the address has it, then without what doesn't work here.
  const asked = { tab: address.tab, ...address.range, ...address.filters } as ListFilters
  const notListed = Boolean(asked.campaign) && !campaignList.some((c) => String(c.id) === asked.campaign)
  // A list still loading, or one kept from an earlier visit, can't say yet that a campaign isn't there.
  const checking = notListed && campaignQuery.isFetching && !campaignQuery.isFetchedAfterMount
  /** A campaign the API answered 404 for, which counts only while there is no list to look it up in. */
  const [refused, setRefused] = useState<string | null>(null)
  const known = campaignQuery.data ? campaignList.map((c) => c.id) : asked.campaign === refused ? [] : null
  const read = readReportView(asked, checking ? null : known)
  const activeTab = read.query.tab ?? "overview"
  const range: RangeParams =
    read.query.from && read.query.to ? { from: read.query.from, to: read.query.to } : { range: read.query.range ?? "30d" }
  const filters: Record<string, string> = Object.fromEntries(
    REPORT_FILTER_KEYS.flatMap((key) => (read.query[key] ? [[key, read.query[key]]] : []))
  )

  const saved = useSavedViews("reports", { enabled: canRead })
  /** What the view just opened held that can't go in an address, for as long as the address holds the rest of it. */
  const [opened, setOpened] = useState<{ query: ListFilters; dropped: string[] } | null>(null)
  const openSaved = (view: SavedViewDto, mode?: "replace") => {
    const wanted = readReportView(view.query, null)
    const query = inFull(wanted.query)
    openView(query, mode)
    setOpened({ query, dropped: wanted.dropped })
  }
  const usual = saved.views.find((view) => view.isDefault)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it changes the address, which isn't React's
    if (bare && usual) openSaved(usual, "replace")
    // eslint-disable-next-line react-hooks/exhaustive-deps -- openSaved is new each render
  }, [bare, usual])

  const dropped = [...new Set([...read.dropped, ...(opened && sameFilters(opened.query, asked) ? opened.dropped : [])])]
  const droppedNote = reportDroppedNote(dropped)
  /** What is on screen now: the address, less anything left out. */
  const shown: ListFilters = { tab: activeTab, ...range, ...filters } as ListFilters
  /** A change of default must not replace the report being looked at. */
  const stay = () => {
    if (bare) openView(shown, "replace")
  }

  const ready = canRead && !checking
  const on = (name: string, extra = true) => ready && activeTab === name && extra

  // The overview query also supplies the measurement badge for every tab: same range and filters.
  const overview = useReportOverview(range, filters, { enabled: ready })
  const notFound = (overview.error as { status?: number } | null)?.status === 404
  if (notFound && !campaignQuery.data && filters.campaign && filters.campaign !== refused) setRefused(filters.campaign)
  const delivery = useReportDelivery(range, filters, { enabled: on("delivery") })
  const audience = useReportAudience(range, filters, { enabled: on("audience") })
  const spend = useReportSpend(range, filters, { enabled: on("spend", canSeeMoney) })
  const campaigns = useReportCampaigns(range, filters, { enabled: on("campaigns") })

  const level = overview.data?.measurementLevel ?? "booked"
  const queries = { overview, delivery, audience, spend, campaigns }
  const open = queries[activeTab as keyof typeof queries]
  const exportRoute = activeTab === "delivery" ? "delivery" : activeTab === "campaigns" ? "campaigns" : null

  function body() {
    if (activeTab === "spend" && !canSeeMoney) {
      return (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Ask your account owner for billing access.
          </CardContent>
        </Card>
      )
    }
    if (open.isError && !open.data) {
      return (
        <ApiErrorBanner
          message={open.error instanceof Error ? open.error.message : "Could not load your reports."}
          onRetry={() => void open.refetch()}
        />
      )
    }
    if (activeTab === "delivery" && delivery.data) return <DeliveryTab report={delivery.data} />
    if (activeTab === "audience" && audience.data) return <AudienceTab report={audience.data} />
    if (activeTab === "spend" && spend.data) return <SpendTab report={spend.data} />
    if (activeTab === "campaigns" && campaigns.data)
      return <CampaignsTab rows={campaigns.data.items} canSeeMoney={canSeeMoney} />
    if (activeTab === "overview" && overview.data)
      return <ReportsOverviewTab report={overview.data} canSeeMoney={canSeeMoney} />
    return <ReportsTabSkeleton tab={activeTab} />
  }

  return (
    <div className="flex flex-1 flex-col gap-6">
      <div className="flex flex-col gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-primary">Workspace</p>
        <h1 className="text-3xl font-semibold tracking-tight">Reports</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          How your campaigns are delivering, who they reach and what they cost.
        </p>
      </div>

      {orgLoading ? (
        <>
          <ToolbarSkeleton tabs={TABS.length} extras={2} />
          <ReportsTabSkeleton tab={activeTab} />
        </>
      ) : !canRead ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Ask your account owner for report access.
          </CardContent>
        </Card>
      ) : (
        <>
          <DashboardToolbar
            view={<DashboardTabs tabs={TABS} value={activeTab} onChange={setTab} />}
            range={range}
            onRangeChange={setRange}
            filters={{
              count: Object.keys(filters).length,
              content: <ReportFilterFields filters={filters} onChange={setFilter} />,
              onClear: clearFilters,
            }}
            showing={showingText(filters, (id) => campaignList.find((c) => String(c.id) === id)?.name)}
            badge={
              <>
                <MeasurementBadge level={level} onClick={() => setExplainOpen(true)} />
                <SavedViewsMenu
                  views={saved.views}
                  loading={saved.loading}
                  failed={saved.failed}
                  onRetry={saved.retry}
                  isOpen={(view) => sameFilters(inFull(readReportView(view.query, null).query), shown)}
                  onOpen={(view) => openSaved(view)}
                  canSave={!checking}
                  onSave={(view) => {
                    stay()
                    return saved.save({ ...view, query: shown })
                  }}
                  onChange={(view, input) => {
                    stay()
                    return saved.change(view, input)
                  }}
                  onDelete={(view) => {
                    stay()
                    return saved.remove(view)
                  }}
                  what="page"
                  placeholder="Westlands, last 7 days"
                />
              </>
            }
            onExport={
              exportRoute
                ? () =>
                    download.mutate({
                      path: reportPath(exportRoute, range, filters, true),
                      filename: exportFileName(exportRoute === "delivery" ? "delivery log" : "campaign report", null, "csv"),
                    })
                : undefined
            }
          />
          {droppedNote ? (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-sm"
            >
              <p className="min-w-0 flex-1 basis-64">{droppedNote}</p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  openView(shown, "replace")
                  setOpened(null)
                }}
              >
                OK
              </Button>
            </div>
          ) : null}
          {body()}
        </>
      )}

      <HowWeEstimateSheet open={explainOpen} onOpenChange={setExplainOpen} level={level} />
    </div>
  )
}
