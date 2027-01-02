import { useMutation } from "@tanstack/react-query"
import { useState } from "react"
import { View } from "react-native"
import {
  BoneText,
  Button,
  Card,
  CardHeader,
  Divided,
  InfoRow,
  LoadError,
  Pill,
  ProgressBar,
  Row,
  Screen,
  Skeleton,
  Text,
  TourTarget,
  type,
  useUi,
  SelectChip,
} from "@workspace/mobile-ui"
import { exportFileName, formatCompact, nairobiDay } from "@workspace/ops-contracts"
import { driverReportCsv, driverReportHtml, paidBetween, reportPeriods, type PeriodKey } from "@workspace/ops-contracts/driver-reports"
import { formatHours, formatKm, sampleTelemetry, shortDay } from "@workspace/ops-contracts/driver-sample"

import { ReportsLoading } from "@/components/app/skeleton"
import { withProfileGate } from "@/components/profile-setup/with-profile-gate"
import { SampleTag } from "@/components/ui/sample-tag"
import { formatKes, monthName, payoutLook, useDriverPayouts } from "@/lib/driver-payouts"
import { useDriverProfile } from "@/lib/driver-profile"
import { shareCsv, sharePdf } from "@/lib/share-file"

/** Hours, distance and ads are samples until screens report; pay is real. The same figures as driver-web's Reports. */
function ReportsScreen() {
  const ui = useUi()
  const payouts = useDriverPayouts()
  const { profile } = useDriverProfile()
  const [key, setKey] = useState<PeriodKey>("this_week")
  const periods = reportPeriods(nairobiDay(new Date()))
  const period = periods.find((p) => p.key === key)!
  const { days, totals } = sampleTelemetry({ from: period.from, to: period.to })
  const monthPayout = period.month ? payouts.data?.items.find((p) => p.periodMonth === period.month) : undefined
  const look = monthPayout ? payoutLook(monthPayout) : null

  const paid = payouts.data ? paidBetween(payouts.data.items, period.from, period.to) : null

  const share = useMutation({
    mutationFn: (kind: "pdf" | "csv") => {
      const filename = exportFileName(`driver-report-${period.from}`, null, kind)
      if (kind === "csv") return shareCsv(driverReportCsv(days), filename)
      return sharePdf(driverReportHtml({ driver: profile?.full_name ?? "", period, days, totals, paidKes: paid! }), filename)
    },
  })
  const sharing = share.isPending ? share.variables : null

  return (
    <Screen
      refreshing={payouts.isRefetching}
      onRefresh={() => void payouts.refetch()}
      footer={
        <TourTarget id="reports-share" style={{ flex: 1, flexDirection: "row", gap: 10 }}>
          <Button
            kind="secondary"
            label="Spreadsheet"
            loading={sharing === "csv"}
            disabled={share.isPending}
            onPress={() => share.mutate("csv")}
            style={{ flex: 1 }}
          />
          {/* Waits for pay, so a PDF never says nothing was paid when it just hasn't loaded. */}
          <Button
            icon="share"
            label="Share PDF"
            loading={sharing === "pdf"}
            disabled={share.isPending || paid === null}
            onPress={() => share.mutate("pdf")}
            style={{ flex: 1 }}
          />
        </TourTarget>
      }
    >
      <TourTarget id="reports-period" style={{ flexDirection: "row" }}>
        <SelectChip title="Period" options={periods.map((p) => ({ value: p.key, label: p.label }))} value={key} onChange={setKey} />
      </TourTarget>
      <Text style={{ ...type.meta, color: ui.muted }}>
        {shortDay(period.from)} to {shortDay(period.to)}
      </Text>
      {share.error ? <LoadError message="That file couldn't be made. Try again." /> : null}

      <Card>
        <Text style={type.card} accessibilityRole="header">
          Pay
        </Text>
        {paid !== null ? (
          <>
            <View style={{ gap: 2 }}>
              <Text style={{ ...type.meta, color: ui.muted }}>Paid to you in this period</Text>
              <Text style={type.heading}>{formatKes(paid)}</Text>
            </View>
            {!period.month ? (
              <Text style={{ ...type.meta, color: ui.muted }}>Admobi pays monthly, so a week usually has no payout of its own.</Text>
            ) : monthPayout && look ? (
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <Text style={type.body}>
                  {monthName(period.month)} payout, {formatKes(monthPayout.amountKes)}
                </Text>
                <Pill tone={look.tone} label={look.label} />
              </View>
            ) : (
              <Text style={{ ...type.meta, color: ui.muted }}>
                No {monthName(period.month)} payout yet. Payouts are added after the month ends.
              </Text>
            )}
          </>
        ) : payouts.isError ? (
          <LoadError message="Your payouts didn't load." note="Your money is safe." onRetry={() => void payouts.refetch()} />
        ) : (
          <Skeleton style={{ gap: 2 }}>
            <BoneText w={168} line={18} />
            <BoneText w={128} line={31} />
          </Skeleton>
        )}
      </Card>

      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={type.card} accessibilityRole="header">
            Your hours
          </Text>
          <SampleTag />
        </View>
        {[
          { label: "Logged in", value: totals.logged },
          { label: "Driving", value: totals.driven },
          { label: "Screen on", value: totals.hours },
        ].map((h) => (
          <View key={h.label} style={{ gap: 6 }} accessible>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Text style={type.body}>{h.label}</Text>
              <Text style={type.row}>{formatHours(h.value)}</Text>
            </View>
            <ProgressBar fraction={totals.logged ? h.value / totals.logged : 0} />
          </View>
        ))}
      </Card>
      <Card flush>
        <CardHeader title="On the road" detail="Sample" />
        <Divided>
          <InfoRow label="Distance" value={formatKm(totals.km)} />
          <InfoRow label="Days worked" value={`${totals.activeDays} of ${days.length}`} />
          <InfoRow label="Ads shown" value={formatCompact(totals.plays)} />
        </Divided>
      </Card>

      <Card flush>
        <CardHeader title="Day by day" detail="Sample. Screen-on hours on the right" />
        <Divided inset={14}>
          {[...days].reverse().map((d) => (
            <Row
              key={d.day}
              title={shortDay(d.day)}
              detail={
                d.logged > 0
                  ? `Logged in ${formatHours(d.logged)} · Driving ${formatHours(d.driven)}\n${[d.area, formatKm(d.km), `${d.plays.toLocaleString("en-KE")} ads`].filter(Boolean).join(" · ")}`
                  : undefined
              }
              value={d.logged > 0 ? formatHours(d.hours) : "Off"}
            />
          ))}
        </Divided>
      </Card>
      <Text style={{ ...type.meta, color: ui.muted }}>
        Hours, distance and ads are sample figures until your screen reports them. Pay is real.
      </Text>
    </Screen>
  )
}

export default withProfileGate(ReportsScreen, ReportsLoading, { pushed: true })
