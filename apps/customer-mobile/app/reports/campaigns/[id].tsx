import { useLocalSearchParams, useRouter } from "expo-router"
import { View } from "react-native"
import { Button, Card, Divided, EmptyState, InfoRow, LoadError, Pill, ProgressBar, Row, Screen, Text, type, useUi, SelectChip } from "@workspace/mobile-ui"
import { exportFileName, formatKes, formatLabel } from "@workspace/ops-contracts"
import { LINKED_REPORT_NOTE, linkedCampaignFacts } from "@workspace/ops-contracts/campaign-change-format"
import { shortDate } from "@workspace/ops-contracts/campaign-flight"
import { reportPath } from "@workspace/ops-contracts/customer-paths"
import {
  HEALTH_LABEL,
  HEALTH_TONE,
  NO_DELIVERY_MESSAGE,
  PHASE_LABEL,
  compactOrDash,
  percentOrDash,
  rangeText,
} from "@workspace/ops-contracts/report-format"
import { sum } from "@workspace/ops-contracts/report-takeaways"

import { SkeletonCampaignReport } from "@/components/app/skeleton"
import { MarketMap } from "@/components/reports/market-map"
import { CreativesPanel, DailyLogPanel, MeasurementRow, PacingPanel, Panel, Stats, count } from "@/components/reports/parts"
import { ReportShare } from "@/components/reports/report-share"
import { MarketHeatPanel, hasValues } from "@/components/reports/tabs"
import { usePeriod } from "@/components/reports/use-period"
import { FORMAT_NAMES, uiTone } from "@/lib/campaign-view"
import { useCampaignReport } from "@/lib/use-analytics"
import { formatCampaignError, useDownloadFile } from "@/lib/use-campaigns"
import { useOrgPermissions } from "@/lib/use-org"

/** One campaign's full report, with the PDFs to send on. Covers the whole campaign by default. */
export default function CampaignReportScreen() {
  const ui = useUi()
  const router = useRouter()
  const id = Number(useLocalSearchParams<{ id: string }>().id)
  const { can, isLoading: orgLoading, failed: orgFailed, retry: retryOrg } = useOrgPermissions()
  const canRead = can("reports:read")
  const period = usePeriod("all")
  const { range } = period
  const query = useCampaignReport(id, range, { enabled: canRead && Number.isInteger(id) })
  const download = useDownloadFile()
  const report = query.data

  if (orgFailed) {
    return (
      <Screen>
        <LoadError message="We couldn't check your access." onRetry={retryOrg} />
      </Screen>
    )
  }
  if (!orgLoading && !canRead) {
    return (
      <Screen>
        <Card>
          <EmptyState icon="lock" title="No report access" detail="Ask your account owner for report access." />
        </Card>
      </Screen>
    )
  }
  if (!Number.isInteger(id) || (query.error as { status?: number } | null)?.status === 404) {
    return (
      <Screen>
        <Card>
          <EmptyState
            icon="bar-chart-2"
            title="We can't find that campaign"
            detail="It may have been deleted."
            action={{ label: "See all reports", onPress: () => router.replace("/reports") }}
          />
        </Card>
      </Screen>
    )
  }
  if (!report) {
    return (
      <Screen>
        {query.isError ? (
          <LoadError message={formatCampaignError(query.error)} onRetry={() => void query.refetch()} />
        ) : (
          <SkeletonCampaignReport />
        )}
      </Screen>
    )
  }

  const { campaign: c, kpis, budget, linked = [], linkedTotals } = report
  const scheduled = sum(report.pacing, "scheduled")
  const delivered = sum(report.pacing, "delivered")

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <View style={{ gap: 6, alignItems: "flex-start" }}>
        <Text style={type.heading} accessibilityRole="header">
          {c.name}
        </Text>
        <Text style={{ ...type.body, color: ui.muted }}>
          {[
            c.phase ? PHASE_LABEL[c.phase] : c.status,
            c.startsOn && c.endsOn ? `${shortDate(c.startsOn)} to ${shortDate(c.endsOn)}` : "Not scheduled",
            c.format ? (FORMAT_NAMES[c.format] ?? formatLabel(c.format)) : null,
            c.market,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Text>
      </View>
      <View style={{ flexDirection: "row" }}>
        <SelectChip title="Period" options={period.options} value={period.value} onChange={period.select} />
      </View>
      {period.calendar}
      {query.isError ? <LoadError message={formatCampaignError(query.error)} onRetry={() => void query.refetch()} saved={Boolean(query.data)} /> : null}

      <Card>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <Text style={type.card}>Progress</Text>
          <Pill tone={uiTone(HEALTH_TONE[c.health.level])} label={HEALTH_LABEL[c.health.level]} />
        </View>
        <ProgressBar fraction={report.flightElapsed ?? 0} />
        <Text style={{ ...type.meta, color: ui.muted }}>
          {percentOrDash(report.flightElapsed)} of the time gone · {percentOrDash(kpis.deliveryRate)} of booked plays ran
        </Text>
        <Text style={type.body}>{c.health.reason}</Text>
      </Card>

      <Stats
        items={[
          {
            label: "Est. impressions",
            value: compactOrDash(kpis.impressions.likely),
            note: rangeText(kpis.impressions.low, kpis.impressions.high) ?? "No audience estimate yet",
          },
          {
            label: "Est. reach",
            value: kpis.reach ? compactOrDash(kpis.reach.likely) : "—",
            note: kpis.reach ? (rangeText(kpis.reach.low, kpis.reach.high) ?? "People, counted once each") : "Appears once estimated",
          },
          { label: "Views per person", value: kpis.frequency === null ? "—" : `${kpis.frequency.toFixed(1)}×` },
          { label: "Plays delivered", value: count(kpis.playsDelivered) },
          { label: "Delivery rate", value: percentOrDash(kpis.deliveryRate), note: "Ran, out of booked" },
          ...(kpis.costPerThousandKes === null
            ? []
            : [{ label: "Cost per 1,000", value: formatKes(kpis.costPerThousandKes), note: "Est. impressions" }]),
        ]}
      />
      <PacingPanel
        hasRows={report.hasDeliveryRows}
        pacing={{
          delivered,
          remaining: Math.max(0, scheduled - delivered),
          rate: scheduled > 0 ? delivered / scheduled : null,
          days: report.pacing,
        }}
      />
      <MarketHeatPanel
        cells={report.marketByDaypart}
        subject="This campaign was"
        empty={
          !hasValues(report.marketByDaypart) &&
          (report.hasDeliveryRows ? "Audience estimates appear here once this campaign has modelled data." : NO_DELIVERY_MESSAGE)
        }
      />
      {report.marketImpressions.some((m) => m.value > 0) ? (
        <Panel title="Areas" description="Estimated impressions. Bolder means more">
          <MarketMap markets={report.marketImpressions} />
        </Panel>
      ) : null}
      <CreativesPanel rows={report.creatives} />
      <DailyLogPanel days={report.dailyLog} />
      {budget.budgetKes !== null ? (
        <Card>
          <Text style={type.card}>Budget</Text>
          {budget.spentKes !== null && budget.budgetKes > 0 ? <ProgressBar fraction={budget.spentKes / budget.budgetKes} /> : null}
          <Text style={{ ...type.body, color: ui.muted }}>
            {[
              budget.spentKes === null ? null : `${formatKes(budget.spentKes)} spent`,
              budget.remainingKes === null ? null : `${formatKes(budget.remainingKes)} left`,
              `of ${formatKes(budget.budgetKes)} for the whole campaign`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </Card>
      ) : null}
      {linked.length > 0 ? (
        <View style={{ gap: 10 }}>
          <View style={{ gap: 2 }}>
            <Text style={type.card} accessibilityRole="header">
              Linked campaigns
            </Text>
            <Text style={{ ...type.meta, color: ui.muted }}>{LINKED_REPORT_NOTE}</Text>
          </View>
          <Card flush>
            <Divided>
              {linked.map((l) => (
                <Row key={l.id} title={l.name} detail={linkedCampaignFacts(l)} onPress={() => router.push(`/reports/campaigns/${l.id}`)} />
              ))}
              {linkedTotals && linkedTotals.playsBooked !== null ? (
                <InfoRow label="Plays booked, with this campaign" value={count(linkedTotals.playsBooked)} />
              ) : null}
              {linkedTotals && linkedTotals.spentKes !== null ? (
                <InfoRow label="Spent, with this campaign" value={formatKes(linkedTotals.spentKes)} />
              ) : null}
            </Divided>
          </Card>
        </View>
      ) : null}
      <MeasurementRow level={report.measurementLevel} />

      {download.error ? <LoadError message={formatCampaignError(download.error)} /> : null}
      <Button
        icon="download"
        label="Download report (PDF)"
        loading={download.isPending && download.variables.path.includes("/pdf")}
        disabled={download.isPending}
        onPress={() =>
          download.mutate({ path: reportPath(`campaigns/${id}/pdf`, range), filename: exportFileName("campaign report", c.name, "pdf") })
        }
      />
      <ReportShare campaign={{ id, name: c.name, status: c.status, startsOn: c.startsOn, endsOn: c.endsOn }} />
      {c.status === "approved" && c.startsOn && c.endsOn ? (
        <Button
          kind="secondary"
          icon="download"
          label="Proof of play (PDF)"
          loading={download.isPending && download.variables.path.includes("proof-of-play")}
          disabled={download.isPending}
          onPress={() =>
            download.mutate({
              path: `/v1/customer/campaigns/${id}/proof-of-play`,
              filename: exportFileName("proof of play", c.name, "pdf"),
            })
          }
        />
      ) : null}
    </Screen>
  )
}
