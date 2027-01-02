import { Bone, BoneText, Button, Card, Divided, EDGE, Icon, Pill, Skeleton, Text, useHideAmounts, useUi, type Tone, type as typeScale } from "@workspace/mobile-ui"
import { ChartCard, ProgressCard, StackedBars } from "@workspace/mobile-charts"
import { canSendPayout, estimateTransferFeeKes, formatCompact, formatDate, formatKes, monthLabel, nairobiDay, payoutDetailsChangedLabel, payoutStatus } from "@workspace/ops-contracts"
import { useRouter } from "expo-router"
import { useMemo, useState } from "react"
import { Pressable, View } from "react-native"

import { MonthStepper, monthName } from "@/components/finances/month-stepper"
import { MoneyScroll } from "@/components/finances/parts"
import { SendPayoutsSheet } from "@/components/finances/send-sheet"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { useChartPalette } from "@/lib/chart-palette"
import { formatOpsError } from "@/lib/format-error"
import { API_URL } from "@/lib/ops-client"
import { useCanDisburse, useFinancePayouts, usePayoutRun } from "@/lib/use-finance"

const TONE: Record<string, Tone> = { settled: "good", pending: "review", processing: "review", failed: "bad", reversed: "bad" }

/**
 * A month's payouts. Someone who holds `payouts` ticks the ones to pay and sends them; Retry is the same
 * thing with one row, so a failed payout goes through the same balance check and the same hold.
 */
export function PayoutsTab() {
  const { hide, hideAll } = useHideAmounts()
  const ui = useUi()
  const palette = useChartPalette()
  const router = useRouter()
  const canSend = useCanDisburse()
  const payouts = useFinancePayouts("all")
  const all = payouts.data?.rows
  // Opens on the latest month with something left to pay.
  const first = useMemo(() => all?.find((row) => canSendPayout(row.status))?.periodMonth.slice(0, 7), [all])
  const [chosenMonth, setMonth] = useState<string | null>(null)
  const month = chosenMonth ?? first ?? nairobiDay(new Date()).slice(0, 7)
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set())
  const [sending, setSending] = useState<number[] | null>(null)

  // Who is on hold. The API refuses them anyway, so an unread run only means finding out later.
  const run = usePayoutRun(month)
  const holdOf = (id: number) => run.data?.drivers.find((driver) => driver.payout?.id === id)?.hold ?? null

  const rows = (all ?? []).filter((row) => row.periodMonth.slice(0, 7) === month)
  // The list holds the latest payouts only; the monthly totals cover every one.
  const totals = payouts.data?.byMonth.find((item) => item.period.slice(0, 7) === month)
  const paidHere = rows.filter((row) => row.status === "settled").reduce((sum, row) => sum + row.amountKes, 0)
  const partial = totals !== undefined && totals.settledKes - paidHere > 1 && all !== undefined && all.at(-1)!.periodMonth.slice(0, 7) >= month
  const sendable = rows.filter((row) => canSendPayout(row.status) && row.driverProfileId !== null && row.method !== null && row.provider === "paystack" && !holdOf(row.id))
  // What's ticked and can still go: a row sent from somewhere else drops out by itself.
  const chosen = sendable.filter((row) => ticked.has(row.id))
  // Over every payout, as on the web, not just this month's.
  const everything = (payouts.data?.byStatus ?? []).reduce((sum, item) => sum + item.amountKes, 0)
  const settled = payouts.data?.byStatus.find((item) => item.status === "settled")?.amountKes ?? 0
  const count = (status: string) => rows.filter((row) => row.status === status).length
  const detail = [
    [count("pending"), "pending"],
    [count("failed"), "failed"],
    [count("reversed"), "reversed"],
    [count("processing"), "sending"],
    [count("settled"), "settled"],
  ]
    .filter(([n]) => n)
    .map(([n, word]) => `${n} ${word}`)
    .join(" · ")

  const toggle = (id: number) =>
    setTicked((now) => {
      const next = new Set(now)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const batch = sendable
    .filter((row) => sending?.includes(row.id))
    .map((row) => ({ id: row.id, name: row.driverName, amountKes: row.amountKes, feeKes: estimateTransferFeeKes(row.method!, row.amountKes) }))

  return (
    <View style={{ flex: 1, backgroundColor: ui.ground }}>
      <MoneyScroll>
        <MonthStepper
          month={month}
          detail={payouts.data ? detail || "Nothing saved" : undefined}
          onChange={(next) => {
            setMonth(next)
            setTicked(new Set())
          }}
        />
        {payouts.isError ? <ApiErrorBanner message={formatOpsError(payouts.error, API_URL)} onRetry={() => void payouts.refetch()} /> : null}
        {payouts.isPending ? (
          <SkeletonPayoutRows />
        ) : rows.length === 0 && !partial ? (
          payouts.isError ? null : (
            <Text style={{ ...typeScale.body, color: ui.muted, textAlign: "center", paddingVertical: 20 }}>No payouts for {monthName(month)} yet. Start a run to type each driver&rsquo;s amount.</Text>
          )
        ) : (
          <Card flush>
            <Divided inset={canSend && sendable.length ? 50 : 14}>
              {rows.map((row) => {
                const status = payoutStatus(row.status)
                const open = canSend && sendable.includes(row)
                const on = open && ticked.has(row.id)
                const failed = row.status === "failed" || row.status === "reversed"
                const body = (
                  <>
                    <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                      <Text style={typeScale.row}>{row.driverName}</Text>
                      <Text style={{ ...typeScale.meta, color: ui.muted }}>
                        {row.method ? `${row.method === "mpesa" ? "M-Pesa" : "Bank"} ${row.destinationMasked ?? ""}` : "Recorded by hand"}
                        {row.mpesaRef ? ` · ${row.mpesaRef}` : ""}
                      </Text>
                      {row.paidAt ? <Text style={{ ...typeScale.meta, color: ui.muted }}>{`Paid ${formatDate(row.paidAt)}`}</Text> : null}
                      {canSendPayout(row.status) && row.detailsChangedAt ? (
                        <Text style={{ ...typeScale.meta, fontWeight: "600" }}>{payoutDetailsChangedLabel(row.detailsChangedAt)}</Text>
                      ) : null}
                      {canSendPayout(row.status) && holdOf(row.id) ? (
                        <Text style={{ ...typeScale.meta, fontWeight: "600", color: ui.bad }}>{`Payouts on hold. ${holdOf(row.id)!.reason}`}</Text>
                      ) : null}
                      {failed && row.failureReason ? <Text style={{ ...typeScale.meta, fontWeight: "600", color: ui.bad }}>{`${status.label} · ${row.failureReason}`}</Text> : null}
                    </View>
                    <View style={{ alignItems: "flex-end", gap: 4 }}>
                      <Text style={typeScale.amount}>{hideAll(row.amountKes.toLocaleString("en-KE"))}</Text>
                      {failed && open ? (
                        <Button size="medium" kind="secondary" label="Retry" onPress={() => setSending([row.id])} accessibilityHint={`Send ${row.driverName}'s payout again`} />
                      ) : (
                        <View style={{ flexDirection: "row" }}>
                          <Pill label={status.label} tone={TONE[row.status] ?? "neutral"} />
                        </View>
                      )}
                    </View>
                  </>
                )
                const style = { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10, minHeight: 64 } as const
                return open ? (
                  <Pressable
                    key={row.id}
                    onPress={() => toggle(row.id)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={[row.driverName, hide(formatKes(row.amountKes)), status.label, payoutDetailsChangedLabel(row.detailsChangedAt)].filter(Boolean).join(", ")}
                    style={({ pressed }) => [style, pressed ? { backgroundColor: ui.hairline } : null]}
                  >
                    <Icon name={on ? "check-square" : "square"} size={22} color={on ? ui.text : ui.faint} />
                    {body}
                  </Pressable>
                ) : (
                  <View key={row.id} style={style}>
                    {canSend && sendable.length ? <View style={{ width: 22 }} /> : null}
                    {body}
                  </View>
                )
              })}
            </Divided>
          </Card>
        )}
        {partial ? (
          <Text style={{ ...typeScale.meta, color: ui.muted }}>{`This list goes back only so far, so some of ${monthName(month)} isn't shown. ${formatKes(totals.settledKes)} was settled in all.`}</Text>
        ) : null}
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button size="medium" kind="secondary" label="New payout run" onPress={() => router.push(`/(ops)/finances/payout-run?month=${month}` as never)} />
          {canSend && sendable.length > 1 ? (
            <Button
              size="medium"
              kind="text"
              label={chosen.length === sendable.length ? "Clear" : `Tick all ${sendable.length}`}
              onPress={() => setTicked(chosen.length === sendable.length ? new Set() : new Set(sendable.map((row) => row.id)))}
            />
          ) : null}
        </View>
        {payouts.data && !canSend && sendable.length ? (
          <Text style={{ ...typeScale.meta, color: ui.muted }}>Sending payouts needs the Driver Payouts permission. An admin can add it under Team.</Text>
        ) : null}
        {everything > 0 ? (
          <ProgressCard
            title={`${Math.round((settled / everything) * 100)}% settled`}
            subtitle="Share of all payout value that has been paid"
            progress={settled / everything}
            caption={`${formatKes(settled)} of ${formatKes(everything)}`}
            palette={palette}
          />
        ) : null}
        {payouts.data?.byMonth.length ? (
          <ChartCard title="Payouts by month" description="The last six months, by status" isEmpty={false} emptyMessage="" palette={palette}>
            <StackedBars
              bars={payouts.data.byMonth.slice(-6).map((item) => ({
                label: monthLabel(item.period),
                segments: [
                  { key: "settled", value: item.settledKes },
                  { key: "pending", value: item.pendingKes },
                  { key: "failed", value: item.failedKes },
                ],
              }))}
              keys={[
                { key: "settled", label: "Settled" },
                { key: "pending", label: "Pending" },
                { key: "failed", label: "Failed" },
              ]}
              format={(value) => hideAll(formatCompact(value))}
              palette={palette}
            />
          </ChartCard>
        ) : null}
      </MoneyScroll>

      {chosen.length ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: EDGE, paddingVertical: 10, borderTopWidth: 1, borderTopColor: ui.border }}>
          <View style={{ flex: 1 }} accessibilityLiveRegion="polite">
            <Text style={{ ...typeScale.meta, color: ui.muted }}>{`${chosen.length} selected`}</Text>
            <Text style={{ ...typeScale.card, color: ui.moneyText }}>{formatKes(chosen.reduce((sum, row) => sum + row.amountKes, 0))}</Text>
          </View>
          <Button label="Review and send" onPress={() => setSending(chosen.map((row) => row.id))} />
        </View>
      ) : null}

      <SendPayoutsSheet
        visible={sending !== null}
        batch={batch}
        changed={sendable.filter((row) => sending?.includes(row.id) && row.detailsChangedAt).map((row) => row.driverName)}
        month={monthName(month)}
        refreshing={payouts.isFetching}
        onOpen={() => void payouts.refetch()}
        onClose={() => {
          setSending(null)
          setTicked(new Set())
        }}
      />
    </View>
  )
}

function SkeletonPayoutRows() {
  return (
    <Card flush>
      <Skeleton>
        {[0, 1, 2, 3, 4].map((i) => (
          <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10, minHeight: 64 }}>
            <Bone w={22} h={22} r={4} />
            <View style={{ flex: 1, gap: 1 }}>
              <BoneText w={i % 2 ? "48%" : "62%"} />
              <BoneText w="40%" line={18} />
            </View>
            <View style={{ alignItems: "flex-end", gap: 6 }}>
              <BoneText w={56} />
              <Bone w={64} h={24} />
            </View>
          </View>
        ))}
      </Skeleton>
    </Card>
  )
}
