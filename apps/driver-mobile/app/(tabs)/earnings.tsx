import { useScrollToTop } from "@react-navigation/native"
import { useMutation } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useRef, useState } from "react"
import { Alert, View, type ScrollView } from "react-native"
import {
  BigAmount,
  Button,
  Card,
  EmptyState,
  LoadError,
  Notice,
  Pill,
  SavedNote,
  Screen,
  SelectChip,
  TabHeader,
  Text,
  TourTarget,
  type,
  useHideAmounts,
  useUi,
} from "@workspace/mobile-ui"
import {
  PAYOUT_STATUS_LABEL,
  exportFileName,
  nairobiDay,
  payoutDestinationLabel,
  payoutFocus,
  payoutMonthBars,
  payoutTakeaway,
  toCsv,
  type DriverPayoutDto,
} from "@workspace/ops-contracts"

import { EarningsLoading, SkeletonEarnings } from "@/components/app/skeleton"
import { PayoutRow } from "@/components/payouts/payout-row"
import { PayoutSheet } from "@/components/payouts/payout-sheet"
import { RoundAction } from "@/components/payouts/round-action"
import { withProfileGate } from "@/components/profile-setup/with-profile-gate"
import { formatKes, monthName, payoutKind, shortDate, useDriverPayouts, type PayoutKind } from "@/lib/driver-payouts"
import { useDriverProfile } from "@/lib/driver-profile"
import { shareCsv } from "@/lib/share-file"

const FILTERS: { key: PayoutKind | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "paid", label: "Paid" },
  { key: "onItsWay", label: "On its way" },
  { key: "failed", label: "Didn't go through" },
]

const CHART_HEIGHT = 96

/** A bar per month; the best paid one in ink, money still on its way outlined. */
function MonthChart({ items }: { items: DriverPayoutDto[] }) {
  const { hide } = useHideAmounts()
  const ui = useUi()
  const bars = payoutMonthBars(items).map((b) => ({
    label: b.label,
    kind: b.segments.find((s) => s.value > 0)?.key,
    value: b.segments.reduce((sum, s) => sum + s.value, 0),
  }))
  const max = Math.max(...bars.map((b) => b.value), 1)
  const best = Math.max(...bars.filter((b) => b.kind === "paid").map((b) => b.value), 0)
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 6 }}>
      {bars.map((bar, i) => {
        const top = bar.kind === "paid" && bar.value === best
        const coming = bar.kind === "onItsWay"
        return (
          <View
            key={i}
            style={{ flex: 1, gap: 6, alignItems: "center" }}
            accessible
            accessibilityLabel={hide(`${bar.label}: ${formatKes(bar.value)}${coming ? ", on its way" : bar.kind === "failed" ? ", didn't go through" : ", paid"}`)}
          >
            <View
              style={{
                alignSelf: "stretch",
                height: Math.max(6, (bar.value / max) * CHART_HEIGHT),
                borderRadius: 6,
                backgroundColor: top ? ui.ink : coming ? ui.moneySoft : bar.kind === "failed" ? ui.badSoft : ui.track,
                ...(coming ? { borderWidth: 1.5, borderStyle: "dashed" as const, borderColor: ui.money } : null),
              }}
            />
            <Text style={{ ...type.small, color: top ? ui.text : ui.muted, fontWeight: top ? "700" : "400" }} numberOfLines={1}>
              {bar.label}
            </Text>
          </View>
        )
      })}
    </View>
  )
}

/** Real payouts only: nothing records hours or daily pay yet, so none are shown here. */
function EarningsScreen() {
  const ui = useUi()
  const router = useRouter()
  const scrollRef = useRef<ScrollView>(null)
  useScrollToTop(scrollRef)
  const payouts = useDriverPayouts()
  const { profile } = useDriverProfile()
  const [filter, setFilter] = useState<PayoutKind | "all">("all")
  const [open, setOpen] = useState<DriverPayoutDto | null>(null)

  const data = payouts.data
  const items = data?.items ?? []
  const count = (key: PayoutKind | "all") => (key === "all" ? items : items.filter((p) => payoutKind(p.status) === key)).length
  const shown = filter === "all" ? items : items.filter((p) => payoutKind(p.status) === filter)
  const download = useMutation({
    mutationFn: () =>
      shareCsv(
        toCsv(
          shown.map((p) => ({
            month: p.periodMonth,
            status: PAYOUT_STATUS_LABEL[p.status] ?? p.status,
            paid_on: p.paidAt ? nairobiDay(new Date(p.paidAt)) : "",
            amount_kes: p.amountKes,
          })),
          ["month", "status", "paid_on", "amount_kes"],
        ),
        exportFileName("payouts", null, "csv"),
      ),
    onError: () => Alert.alert("Couldn't make the file", "Try again in a moment."),
  })
  const coming = items.find((p) => payoutKind(p.status) === "onItsWay")
  // The same rule as Home: only when the payout that matters now is the one that failed.
  const focus = data ? payoutFocus(data) : null
  const last = data?.summary.lastPayout

  return (
    <>
      <Screen
        header={<TabHeader title="Earnings" />}
        scrollRef={scrollRef}
        refreshing={payouts.isRefetching}
        onRefresh={() => void payouts.refetch()}
      >
        {!data ? (
          payouts.isError ? (
            <LoadError message="Your money is safe. Check your connection and try again." note="Your money is safe." onRetry={() => void payouts.refetch()} />
          ) : (
            <SkeletonEarnings />
          )
        ) : (
          <>
            <SavedNote queries={[payouts]} />
            {focus?.kind === "problem" ? (
              <Card>
                <Notice
                  title={`Your ${monthName(focus.payout.periodMonth)} payout ${focus.payout.status === "reversed" ? "was reversed" : "didn't go through"}`}
                  detail="Your money is safe with Admobi. Check your payout details, and tell us if anything is wrong."
                />
                <Button label="Check payout details" onPress={() => router.push("/settings/payout")} />
              </Card>
            ) : null}
            <TourTarget id="earnings-total" style={{ alignItems: "center", gap: 8 }}>
              <Text style={{ ...type.label, color: ui.muted }}>Paid to you in {new Date().getFullYear()}</Text>
              <BigAmount value={data.summary.paidThisYearKes} />
              {data.summary.pendingKes > 0 ? (
                <View>
                  <Pill tone="money" label={`${formatKes(data.summary.pendingKes)} on its way`} />
                </View>
              ) : null}
              {last ? (
                <Text style={{ ...type.meta, color: ui.muted }}>
                  Last payout {formatKes(last.amountKes)}
                  {last.paidAt ? `, paid ${shortDate(last.paidAt)}` : ""}
                </Text>
              ) : null}
            </TourTarget>
            <View style={{ flexDirection: "row", gap: 8, alignSelf: "center", width: 260 }}>
              <RoundAction icon="file-text" label="Reports" onPress={() => router.push("/reports")} />
              <RoundAction icon="credit-card" label="Payout details" onPress={() => router.push("/settings/payout")} />
            </View>

            {items.length === 0 ? (
              <TourTarget id="earnings-history">
                <Card>
                  <EmptyState
                    icon="credit-card"
                    title="No payouts yet"
                    detail="Each monthly payout is added the moment Admobi saves it."
                  />
                </Card>
              </TourTarget>
            ) : (
              <>
                <Card>
                  <Text style={type.body}>
                    {payoutTakeaway(items) ??
                      (coming ? `Your ${monthName(coming.periodMonth)} payout is on its way.` : "Your payouts, month by month.")}
                  </Text>
                  <MonthChart items={items} />
                </Card>
                <Card flush>
                  <TourTarget id="earnings-history" style={{ flexDirection: "row", padding: 14, paddingBottom: 6 }}>
                    <SelectChip
                      title="Payouts"
                      showTitle
                      options={FILTERS.filter((f) => count(f.key) > 0).map((f) => ({ value: f.key, label: `${f.label} (${count(f.key)})` }))}
                      value={filter}
                      onChange={setFilter}
                      usual="all"
                    />
                  </TourTarget>
                  {shown.map((p) => (
                    <PayoutRow key={p.id} payout={p} onPress={() => setOpen(p)} />
                  ))}
                </Card>
                <Button kind="secondary" icon="download" label="Download as CSV" loading={download.isPending} onPress={() => download.mutate()} />
              </>
            )}
            <View style={{ height: 60 }} />
          </>
        )}
      </Screen>
      <PayoutSheet payout={open} destination={profile ? payoutDestinationLabel(profile) : null} onClose={() => setOpen(null)} />
    </>
  )
}

export default withProfileGate(EarningsScreen, EarningsLoading)
