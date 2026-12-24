import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"
import { Button, Card, EmptyState, LoadError, Pill, ProgressBar, Screen, Text, type, useUi } from "@workspace/mobile-ui"
import { exportFileName, formatKes, formatLabel, type DateRangeKey } from "@workspace/ops-contracts"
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

import { SkeletonStatCards } from "@/components/app/skeleton"
import { CreativesPanel, DailyLogPanel, MeasurementRow, PacingPanel, RANGES, Stats, count } from "@/components/reports/parts"
import { MarketHeatPanel, hasValues } from "@/components/reports/tabs"
import { ChipRow } from "@/components/ui/chip-row"
import { FORMAT_NAMES, uiTone } from "@/lib/campaign-view"
import { useCampaignReport } from "@/lib/use-analytics"
import { formatCampaignError, useDownloadFile } from "@/lib/use-campaigns"
import { useOrgPermissions } from "@/lib/use-org"

/** One campaign's full report, with the PDFs to send on. Covers the whole campaign by default. */
export default function CampaignReportScreen() {
  const ui = useUi()
  const router = useRouter()
  const id = Number(useLocalSearchParams<{ id: string }>().id)
  const { can, isLoading: orgLoading } = useOrgPermissions()
  const canRead = can("reports:read")
  const [rangeKey, setRangeKey] = useState<DateRangeKey>("all")
  const range = { range: rangeKey }
  const query = useCampaignReport(id, range, { enabled: canRead && Number.isInteger(id) })
  const download = useDownloadFile()
  const report = query.data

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
          <SkeletonStatCards count={6} />
        )}
      </Screen>
    )
  }

  const { campaign: c, kpis, budget } = report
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
      <ChipRow items={RANGES} value={rangeKey} onChange={setRangeKey} />
      {query.isError ? <LoadError message={formatCampaignError(query.error)} onRetry={() => void query.refetch()} /> : null}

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
