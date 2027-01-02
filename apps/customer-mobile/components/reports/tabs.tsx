import { DeltaPill, DonutChart, Heatmap, RankBars, ShareBar, TrendChart } from "@workspace/mobile-charts"
import { useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"
import {
  Button,
  Card,
  CardHeader,
  Divided,
  EmptyState,
  Notice,
  Pill,
  ProgressBar,
  Row,
  Text,
  type,
  useUi,
  SelectChip,
  ChipScroll,
  useHideAmounts,
} from "@workspace/mobile-ui"
import {
  DAYPARTS,
  DAYPART_HOURS,
  DAYPART_LABELS,
  REPORT_MARKETS,
  formatCompact,
  formatKes,
  type HeatCell,
  type NamedValue,
  type ReportAudienceDto,
  type ReportCampaignRowDto,
  type ReportDeliveryDto,
  type ReportOverviewDto,
  type ReportSpendDto,
  reachReading,
} from "@workspace/ops-contracts"
import { shortDate } from "@workspace/ops-contracts/campaign-flight"
import {
  HEALTH_LABEL,
  HEALTH_TONE,
  MARKET_NOTES,
  NO_DELIVERY_MESSAGE,
  NO_MATCH_MESSAGE,
  PHASE_LABEL,
  compactOrDash,
  percentOrDash,
  rangeText,
  spendPace,
} from "@workspace/ops-contracts/report-format"
import { average, leader, low, pct, peak, shortDay, sum, topCell } from "@workspace/ops-contracts/report-takeaways"

import { CreativesPanel, DailyLogPanel, PacingPanel, Panel, Stats, count } from "@/components/reports/parts"
import { SearchField } from "@/components/ui/search-field"
import { MarketMap } from "@/components/reports/market-map"
import { uiTone } from "@/lib/campaign-view"
import { useChartPalette } from "@/lib/chart-palette"

const NO_ESTIMATE = "Audience estimates appear here once your campaigns have modelled data."
const NO_SPEND = "Spend appears here once your campaigns are charged."
const DAYPART_COLUMNS = DAYPARTS.map((d) => DAYPART_LABELS[d])
const DAYPART_HINTS = DAYPARTS.map((d) => DAYPART_HOURS[d].label)
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

const asCells = (heat: HeatCell[]) => heat.map((c) => ({ row: c.x, column: c.y, value: c.value }))
export const hasValues = (heat: HeatCell[]) => heat.some((c) => c.value !== null)

export function MarketHeatPanel({ cells, subject, empty }: { cells: HeatCell[]; subject: string; empty: string | false }) {
  const palette = useChartPalette()
  const top = topCell(asCells(cells))
  return (
    <Panel
      title="Areas and times"
      description="Estimated impressions by area and time of day. Bolder means more"
      empty={empty}
      takeaway={top ? `${subject} seen most in ${top.row} in the ${top.column.toLowerCase()}.` : undefined}
    >
      <Heatmap rows={[...REPORT_MARKETS]} columns={DAYPART_COLUMNS} columnHints={DAYPART_HINTS} cells={cells} palette={palette} />
    </Panel>
  )
}

function flightText(r: ReportCampaignRowDto) {
  return r.startsOn && r.endsOn ? `${shortDate(r.startsOn)} to ${shortDate(r.endsOn)}` : "Not scheduled"
}

function CampaignReportCard({
  row,
  onPress,
  showNext = false,
  showMoney = false,
}: {
  row: ReportCampaignRowDto
  onPress: () => void
  showNext?: boolean
  /** Adds the budget and the cost per 1,000. */
  showMoney?: boolean
}) {
  const ui = useUi()
  return (
    <View style={{ paddingBottom: 14 }}>
      <Row
        title={row.name}
        detail={[row.phase ? PHASE_LABEL[row.phase] : row.status, flightText(row), row.market].filter(Boolean).join(" · ")}
        trailing={<Pill tone={uiTone(HEALTH_TONE[row.health.level])} label={HEALTH_LABEL[row.health.level]} />}
        onPress={onPress}
      />
      <View style={{ paddingHorizontal: 14, gap: 6 }}>
        {row.deliveryRate === null ? null : <ProgressBar fraction={row.deliveryRate} />}
        <Text style={{ ...type.meta, color: ui.muted }}>
          {[
            row.deliveryRate === null ? "No plays yet" : `${pct(row.deliveryRate)} of booked plays ran`,
            row.impressions.likely === null ? null : `est. ${compactOrDash(row.impressions.likely)} impressions`,
            row.spentKes === null ? null : `${formatKes(row.spentKes)} spent`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Text>
        {showMoney && (row.budgetKes !== null || row.costPerThousandKes !== null) ? (
          <Text style={{ ...type.meta, color: ui.muted }}>
            {[
              row.budgetKes === null ? null : `${formatKes(row.budgetKes)} budget`,
              row.costPerThousandKes === null ? null : `${formatKes(row.costPerThousandKes)} per 1,000 est. impressions`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        ) : null}
        {showNext && row.health.level !== "on_track" ? (
          <Text style={type.meta}>{[row.health.reason, row.health.nextAction].filter(Boolean).join(" · ")}</Text>
        ) : null}
      </View>
    </View>
  )
}

export function OverviewTab({ report, canSeeMoney }: { report: ReportOverviewDto; canSeeMoney: boolean }) {
  const router = useRouter()
  const palette = useChartPalette()
  const { impressions, ledger, whatsWorking: w } = report
  const range = impressions ? rangeText(impressions.low, impressions.high) : null
  const unit = impressions ? "est. impressions" : "plays"
  const best = [
    { label: "Area", hit: w.topMarket },
    { label: "Time of day", hit: w.topDaypart },
    { label: "Artwork", hit: w.topCreative },
  ]
  return (
    <>
      <Panel
        title="Estimated impressions"
        description={impressions ? (range ? `Likely, in a range of ${range}` : "Estimate") : "No audience estimate yet. Plays are counted, but people are not."}
      >
        {impressions ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Text style={type.title}>{count(impressions.current)}</Text>
            <DeltaPill delta={impressions} good="up" palette={palette} />
          </View>
        ) : null}
        {impressions ? (
          <TrendChart
            points={report.impressionsTrend}
            series={[{ key: "impressions", label: "Est. impressions" }]}
            palette={palette}
            height={150}
          />
        ) : null}
      </Panel>
      <Stats
        items={[
          { label: "Plays delivered", value: count(report.playsDelivered.current), delta: report.playsDelivered },
          {
            label: "Delivery rate",
            value: report.deliveryRate ? percentOrDash(report.deliveryRate.current) : "—",
            note: "Ran, out of booked",
            delta: report.deliveryRate,
          },
          {
            label: "Reach",
            value: report.reachLikely === null ? "—" : formatCompact(report.reachLikely),
            note: report.reachLikely === null ? "Pick one campaign to see it" : "People, counted once each",
          },
          ...(canSeeMoney
            ? [
                {
                  label: "Cost per 1,000",
                  value: report.costPerThousandKes ? formatKes(report.costPerThousandKes.current) : "—",
                  note: report.costPerThousandKes ? "Est. impressions" : "Needs an estimate, and no area or time filter",
                  delta: report.costPerThousandKes,
                  good: "down" as const,
                },
              ]
            : []),
        ]}
      />
      <PacingPanel pacing={report.pacing} hasRows={report.hasDeliveryRows} />
      <Card flush>
        <CardHeader title="What's working" detail={report.hasDeliveryRows ? `By ${unit}` : undefined} />
        {report.hasDeliveryRows ? (
          <Divided>
            {best.map((b) => (
              <Row key={b.label} title={b.hit?.name ?? "No data yet"} detail={b.label} value={b.hit ? compactOrDash(b.hit.value) : undefined} />
            ))}
          </Divided>
        ) : (
          <Row title={NO_DELIVERY_MESSAGE} />
        )}
      </Card>
      <Card flush>
        <CardHeader title="Campaign health" />
        <Text style={{ ...type.meta, color: palette.muted, paddingHorizontal: 14, paddingBottom: 4 }}>
          {[
            `${ledger.atRisk} at risk`,
            `${ledger.watch} to watch`,
            `${ledger.endingSoon} ending within 7 days`,
            ledger.unspentBudgetKes === null ? null : `${formatKes(ledger.unspentBudgetKes)} unspent`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Text>
        {ledger.rows.length === 0 ? (
          <Row title="Campaigns appear here once you create one." />
        ) : (
          <Divided>
            {ledger.rows.map((r) => (
              <CampaignReportCard key={r.id} row={r} showNext onPress={() => router.push(`/reports/campaigns/${r.id}`)} />
            ))}
          </Divided>
        )}
      </Card>
    </>
  )
}

export function DeliveryTab({ report }: { report: ReportDeliveryDto }) {
  const palette = useChartPalette()
  const none = !report.hasDeliveryRows && NO_DELIVERY_MESSAGE
  const { totals } = report
  const worst = leader(report.missedByDaypart)
  const busiest = peak(report.activeVehiclesTrend, "vehicles")
  return (
    <>
      <Stats
        items={[
          { label: "Booked", value: count(totals.scheduled), note: "Plays" },
          { label: "Ran", value: count(totals.delivered), note: report.deliveryRate === null ? "Plays" : `${pct(report.deliveryRate)} of booked` },
          { label: "Missed", value: count(totals.missed), note: "Booked, didn't run" },
          { label: "Extra", value: count(totals.over), note: "Beyond the schedule" },
          { label: "Vehicle hours", value: formatCompact(totals.vehicleHours), note: "On the road" },
          { label: "Distance", value: `${formatCompact(totals.distanceKm)} km`, note: "While playing" },
        ]}
      />
      <Panel
        title="Booked and ran"
        description="Plays each day"
        empty={none}
        takeaway={totals.scheduled > 0 ? `${count(totals.delivered)} of the ${count(totals.scheduled)} plays you booked ran.` : undefined}
      >
        <TrendChart
          points={report.trend}
          series={[{ key: "delivered", label: "Ran", previousKey: "scheduled" }]}
          palette={palette}
          accessibilityLabel="Plays that ran each day, against plays booked"
        />
        <Text style={{ ...type.meta, color: palette.muted }}>The dashed line is what was booked.</Text>
      </Panel>
      <Panel
        title="Missed plays by time of day"
        empty={none || (!worst && "No missed plays in this period.")}
        takeaway={worst ? `Most were in the ${worst.name.toLowerCase()} (${pct(worst.share)} of them).` : undefined}
      >
        <RankBars data={report.missedByDaypart} palette={palette} />
      </Panel>
      <Panel
        title="Vehicles"
        description="How many carried your ads each day"
        empty={none}
        takeaway={busiest ? `Busiest day: ${shortDay(busiest.day)}, with ${count(busiest.value)} vehicles.` : undefined}
      >
        <TrendChart points={report.activeVehiclesTrend} series={[{ key: "vehicles", label: "Vehicles" }]} palette={palette} height={140} />
      </Panel>
      <CreativesPanel rows={report.creatives} />
      <DailyLogPanel days={report.dailyLog} />
    </>
  )
}

export function AudienceTab({ report }: { report: ReportAudienceDto }) {
  const palette = useChartPalette()
  const none = !hasValues(report.marketByDaypart) && (report.hasDeliveryRows ? NO_ESTIMATE : NO_DELIVERY_MESSAGE)
  const market = leader(report.byMarket)
  const time = leader(report.daypartShare)
  const slot = topCell(asCells(report.weekdayByDaypart))
  const reading = report.reach ? reachReading(sum(report.marketImpressions, "value"), report.reach.likely) : null
  return (
    <>
      <MarketHeatPanel cells={report.marketByDaypart} subject="Your ad was" empty={none} />
      <Panel
        title="Areas"
        description="Estimated impressions. Bolder means more"
        empty={none}
        takeaway={market ? `${market.name} brought ${pct(market.share)} of the total.` : undefined}
      >
        <MarketMap markets={report.byMarket} />
        <RankBars data={report.byMarket.filter((m) => m.value > 0)} palette={palette} />
      </Panel>
      <Panel
        title="Time of day"
        empty={none || (report.daypartShare.length === 0 && NO_ESTIMATE)}
        takeaway={time ? `The ${time.name.toLowerCase()} brought ${pct(time.share)} of your impressions.` : undefined}
      >
        <ShareBar data={report.daypartShare} palette={palette} />
      </Panel>
      <Panel
        title="Day of the week"
        description="Estimated impressions. Bolder means more"
        empty={none}
        takeaway={slot ? `Your strongest slot: ${slot.row} ${slot.column.toLowerCase()}.` : undefined}
      >
        <Heatmap rows={WEEKDAYS} columns={DAYPART_COLUMNS} columnHints={DAYPART_HINTS} cells={report.weekdayByDaypart} palette={palette} />
      </Panel>
      {reading ? (
        <Card>
          <Text style={type.body}>{reading.text}</Text>
        </Card>
      ) : null}
      {report.reach ? (
        <Stats
          items={[
            {
              label: "Est. reach",
              value: compactOrDash(report.reach.likely),
              note: rangeText(report.reach.low, report.reach.high) ?? "People, counted once each",
            },
            {
              label: "Views per person",
              value: report.reach.frequency === null ? "—" : `${report.reach.frequency.toFixed(1)}×`,
              note: `Up to ${shortDate(report.reach.asOf)}`,
            },
          ]}
        />
      ) : (
        <Panel title="Reach" empty="Reach counts people once, so it can't be added across campaigns. Pick one campaign in Filters to see it." />
      )}
      <Card flush>
        <CardHeader title="About these places" />
        <Divided>
          {REPORT_MARKETS.map((m) => (
            <Row key={m} title={m} detail={MARKET_NOTES[m]} />
          ))}
        </Divided>
      </Card>
    </>
  )
}

export function SpendTab({ report }: { report: ReportSpendDto }) {
  const { hideAll } = useHideAmounts()
  const palette = useChartPalette()
  const filtered = report.spentKes === null
  const trend = report.costPerThousandTrend
  const avg = average(trend, "cost")
  const cheapest = low(trend, "cost")
  const share = (rows: NamedValue[] | null) => !rows?.length && (filtered ? "Clear the filters to see spend." : NO_SPEND)
  const campaign = leader(report.byCampaign ?? [])
  const objective = leader(report.byObjective ?? [])
  const format = leader(report.byFormat ?? [])
  return (
    <>
      {filtered ? (
        <Notice
          tone="review"
          title="Spend isn't split by area, time or format"
          detail="Charges are held per campaign. Clear those filters to see them."
        />
      ) : null}
      <Stats
        items={[
          { label: "Spend", value: report.spentKes ? formatKes(report.spentKes.current) : "—", delta: report.spentKes, good: "neutral" },
          {
            label: "Cost per 1,000",
            value: report.costPerThousandKes === null ? "—" : formatKes(report.costPerThousandKes),
            note: "Est. impressions, tax left out",
          },
          {
            label: "Budget used",
            value: percentOrDash(report.budgetUsed),
            note: report.budgetKes === null ? undefined : `Of ${formatKes(report.budgetKes)} booked`,
          },
          {
            label: "Unspent",
            value: report.unspentKes === null ? "—" : formatKes(report.unspentKes),
            note: "Live and scheduled campaigns",
          },
        ]}
      />
      <Panel
        title="What you paid to be seen"
        description="KES per 1,000 estimated impressions, and spend each day"
        empty={avg === undefined && (report.hasDeliveryRows ? "This needs spend and an audience estimate." : NO_DELIVERY_MESSAGE)}
        takeaway={
          avg === undefined || !cheapest
            ? undefined
            : `On average ${formatKes(Math.round(avg))} to be seen 1,000 times. Cheapest day: ${shortDay(cheapest.day)} (${formatKes(Math.round(cheapest.value))}).`
        }
      >
        <TrendChart points={trend} series={[{ key: "cost", label: "Cost per 1,000", format: formatKes }]} palette={palette} height={140} />
        <TrendChart points={trend} series={[{ key: "spend", label: "Spend", format: formatKes }]} palette={palette} height={140} />
      </Panel>
      <Panel
        title="By campaign"
        empty={share(report.byCampaign)}
        takeaway={campaign ? `${campaign.name} took ${pct(campaign.share)} of your spend.` : undefined}
      >
        <DonutChart
          data={report.byCampaign ?? []}
          palette={palette}
          format={formatKes}
          centerLabel="KES"
          centerValue={hideAll(formatCompact((report.byCampaign ?? []).reduce((sum, r) => sum + r.value, 0)))}
        />
      </Panel>
      <Panel
        title="By goal"
        empty={share(report.byObjective)}
        takeaway={objective ? `${pct(objective.share)} went to ${objective.name.toLowerCase()}.` : undefined}
      >
        <ShareBar data={report.byObjective ?? []} palette={palette} />
      </Panel>
      <Panel
        title="By format"
        empty={share(report.byFormat)}
        takeaway={format ? `Most went on ${format.name} (${pct(format.share)}).` : undefined}
      >
        <RankBars data={report.byFormat ?? []} palette={palette} format={formatKes} />
      </Panel>
      <Card flush>
        <CardHeader title="Is spending on pace?" />
        {report.burn.length === 0 ? (
          <Row title="Campaigns with a budget appear here." />
        ) : (
          <Divided>
            {report.burn.map((r) => {
              const pace = spendPace(r)
              return (
                <Row
                  key={r.campaignId}
                  title={r.name}
                  detail={`${percentOrDash(r.budgetUsed)} of budget · ${percentOrDash(r.flightElapsed)} of the time`}
                  trailing={<Pill tone={uiTone(pace.tone)} label={pace.label} />}
                />
              )
            })}
          </Divided>
        )}
      </Card>
    </>
  )
}

const FILTERS = [
  { value: "all", label: "All" },
  { value: "live", label: "Live" },
  { value: "scheduled", label: "Scheduled" },
  { value: "completed", label: "Completed" },
  { value: "attention", label: "Needs attention" },
] as const
const SORTS = [
  { value: "start", label: "Newest" },
  { value: "name", label: "Name" },
  { value: "delivery", label: "Lowest delivery" },
  { value: "impressions", label: "Most impressions" },
] as const
type Filter = (typeof FILTERS)[number]["value"]
type Sort = (typeof SORTS)[number]["value"]

const COMPARE: Record<Sort, (a: ReportCampaignRowDto, b: ReportCampaignRowDto) => number> = {
  start: (a, b) => (b.startsOn ?? "").localeCompare(a.startsOn ?? ""),
  name: (a, b) => a.name.localeCompare(b.name),
  // No rate yet sorts last: "lowest delivery" shouldn't lead with campaigns that have no data.
  delivery: (a, b) => (a.deliveryRate ?? 2) - (b.deliveryRate ?? 2),
  impressions: (a, b) => (b.impressions.likely ?? -1) - (a.impressions.likely ?? -1),
}

export function CampaignsTab({ rows, canSeeMoney }: { rows: ReportCampaignRowDto[]; canSeeMoney: boolean }) {
  const router = useRouter()
  const [filter, setFilter] = useState<Filter>("all")
  const [sort, setSort] = useState<Sort>("start")
  const [search, setSearch] = useState("")
  const [shown, setShown] = useState(15)
  const q = search.trim().toLowerCase()
  const visible = rows
    .filter((r) => filter === "all" || (filter === "attention" ? r.health.level !== "on_track" : r.phase === filter))
    .filter((r) => r.name.toLowerCase().includes(q))
    .sort(COMPARE[sort])

  if (rows.length === 0) {
    return (
      <Card>
        <EmptyState icon="bar-chart-2" title="No campaigns yet" detail="They appear here once you create one." />
      </Card>
    )
  }
  return (
    <>
      <SearchField value={search} onChange={setSearch} placeholder="Search campaigns" label="Search campaigns by name" />
      <ChipScroll>
        <SelectChip title="Status" showTitle options={FILTERS} value={filter} onChange={setFilter} usual="all" />
        <SelectChip title="Sort" showTitle options={SORTS} value={sort} onChange={setSort} />
      </ChipScroll>
      <Card flush>
        <CardHeader title={`${visible.length} campaign${visible.length === 1 ? "" : "s"}`} />
        {visible.length === 0 ? (
          <Row title={NO_MATCH_MESSAGE} />
        ) : (
          <Divided>
            {visible.slice(0, shown).map((r) => (
              <CampaignReportCard key={r.id} row={r} showMoney={canSeeMoney} onPress={() => router.push(`/reports/campaigns/${r.id}`)} />
            ))}
          </Divided>
        )}
      </Card>
      {visible.length > shown ? <Button kind="secondary" label="Show more" onPress={() => setShown(shown + 15)} /> : null}
    </>
  )
}
