import { DeltaPill, TrendChart, type DeltaGood } from "@workspace/mobile-charts"
import { useState } from "react"
import { View } from "react-native"
import { Button, Card, CardHeader, SavedNote, Segmented, SkeletonChart, Text, type, useUi, SelectChip } from "@workspace/mobile-ui"
import { formatCompact, formatKes, type DailyPoint, type Delta } from "@workspace/ops-contracts"
import { percentOrDash } from "@workspace/ops-contracts/report-format"
import { overlayPrevious } from "@workspace/ops-contracts/report-takeaways"

import { usePeriod } from "@/components/reports/use-period"
import { useChartPalette } from "@/lib/chart-palette"
import { useFinanceSummary, useReportOverview } from "@/lib/use-analytics"

type Figure = { label: string; value: string; delta?: Delta | null; good: DeltaGood }
type Source = { label: string; points: DailyPoint[]; before?: DailyPoint[]; field: string; format: (value: number) => string; empty: string }

/** What a period brought: the figures with their change, and one chart over the period before. */
export function ResultsCard({ canBilling, canReports, onReports }: { canBilling: boolean; canReports: boolean; onReports: () => void }) {
  const ui = useUi()
  const palette = useChartPalette()
  const period = usePeriod("30d")
  const { range } = period
  const [chosen, setChosen] = useState("Spend")

  const finance = useFinanceSummary(range, { enabled: canBilling })
  const report = useReportOverview(range, {}, { enabled: canReports })
  const f = canBilling ? finance.data : undefined
  const r = canReports ? report.data : undefined

  const last = (f ?? r)?.range.previous
  const before = last ? { from: last.start, to: last.end } : undefined
  const financeBefore = useFinanceSummary(before ?? range, { enabled: canBilling && !!before })
  const reportBefore = useReportOverview(before ?? range, {}, { enabled: canReports && !!before })
  // Without a period before, or while it's still loading, these hold some other period's days.
  const fb = before && !financeBefore.isPlaceholderData ? financeBefore.data : undefined
  const rb = before && !reportBefore.isPlaceholderData ? reportBefore.data : undefined

  const figures: Figure[] = [
    ...(f ? [{ label: "Spent", value: formatKes(f.spentKes.current), delta: f.spentKes, good: "neutral" as const }] : []),
    ...(r
      ? [
          { label: "Est. impressions", value: r.impressions ? formatCompact(r.impressions.current) : "—", delta: r.impressions, good: "up" as const },
          { label: "Delivered", value: percentOrDash(r.deliveryRate?.current), delta: r.deliveryRate, good: "up" as const },
        ]
      : []),
  ]
  const sources: Source[] = [
    ...(f
      ? [
          {
            label: "Spend",
            points: f.spendTrend,
            before: fb?.spendTrend,
            field: "spent",
            format: formatKes,
            empty: "Spending appears here once your campaigns are charged.",
          },
        ]
      : []),
    ...(r
      ? [
          {
            label: "Impressions",
            points: r.impressionsTrend,
            before: rb?.impressionsTrend,
            field: "impressions",
            format: formatCompact,
            empty: "Audience estimates appear here once your campaigns have some.",
          },
          {
            label: "Plays",
            points: r.pacing.days,
            before: rb?.pacing.days,
            field: "delivered",
            format: formatCompact,
            empty: "Plays appear here once your campaigns are reporting.",
          },
        ]
      : []),
  ]
  const source = sources.find((s) => s.label === chosen) ?? sources[0]
  const points = source ? overlayPrevious(source.points, source.before, source.field) : []
  const hasBefore = points.some((p) => p.previous !== null)

  const failed = (canBilling && finance.isError && !f) || (canReports && report.isError && !r)
  const loading = (canBilling && finance.isPending) || (canReports && report.isPending)
  const changing = (canBilling && finance.isPlaceholderData) || (canReports && report.isPlaceholderData)

  return (
    <>
      {period.calendar}
      <Card flush>
        <CardHeader title="Results" action={canReports ? { label: "Reports", onPress: onReports } : undefined} />
        <View style={{ padding: 14, paddingTop: 4, gap: 14, opacity: changing ? 0.5 : 1 }} accessibilityState={{ busy: changing }}>
          <View style={{ flexDirection: "row" }}>
            <SelectChip title="Period" options={period.options} value={period.value} onChange={period.select} />
          </View>
          <SavedNote queries={[finance, report]} />
          {figures.length > 0 ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 10 }}>
              {figures.map((figure) => (
                <View key={figure.label} style={{ flexGrow: 1, flexBasis: "28%", gap: 2 }}>
                  <Text style={{ ...type.meta, color: ui.muted }}>{figure.label}</Text>
                  <Text style={type.amount} numberOfLines={1} adjustsFontSizeToFit>
                    {figure.value}
                  </Text>
                  {figure.delta ? <DeltaPill delta={figure.delta} good={figure.good} palette={palette} /> : null}
                </View>
              ))}
            </View>
          ) : null}
          {loading && !source ? <SkeletonChart /> : null}
          {source ? (
            <>
              {sources.length > 1 ? (
                <Segmented fill options={sources.map((s) => ({ value: s.label, label: s.label }))} value={source.label} onChange={setChosen} />
              ) : null}
              {points.some((p) => Number(p.value) > 0) ? (
                <TrendChart
                  // A day picked in one line or period means nothing in another.
                  key={[source.label, ...Object.values(range)].join()}
                  points={points}
                  series={[{ key: "value", label: source.label, previousKey: hasBefore ? "previous" : undefined, format: source.format }]}
                  palette={palette}
                  height={150}
                  accessibilityLabel={`${source.label} by day${hasBefore ? ", with the period before" : ""}`}
                />
              ) : (
                <Text style={{ ...type.body, color: ui.muted }}>{source.empty}</Text>
              )}
            </>
          ) : null}
          {failed ? (
            <View style={{ gap: 8 }}>
              <Text style={{ ...type.body, color: ui.muted }}>
                {source ? "Some of this didn't load." : "We couldn't load your results."}
              </Text>
              <Button
                kind="secondary"
                size="medium"
                label="Try again"
                onPress={() => {
                  if (finance.isError) void finance.refetch()
                  if (report.isError) void report.refetch()
                }}
              />
            </View>
          ) : null}
        </View>
      </Card>
    </>
  )
}
