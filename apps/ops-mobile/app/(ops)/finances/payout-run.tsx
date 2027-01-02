import { useMutation } from "@tanstack/react-query"
import { Button, Card, Divided, EmptyState, Notice, Pill, Screen, Text, type as typeScale, useUi, ShowAmounts } from "@workspace/mobile-ui"
import { NOTHING_TO_SEND, amountsDiffer, canSendPayout, createInFlightGuard, formatKes, nairobiDay, payoutDetailsChangedLabel, payoutsToSend, payoutStatus } from "@workspace/ops-contracts"
import type { PayoutRunDto } from "@workspace/ops-api-client"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useMemo, useState } from "react"
import { View } from "react-native"

import { SkeletonPayoutRun } from "@/components/app/skeleton"
import { MonthStepper, monthName } from "@/components/finances/month-stepper"
import { PayoutHold } from "@/components/finances/payout-hold"
import { SendPayoutsSheet } from "@/components/finances/send-sheet"
import { Field } from "@/components/ui"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { formatOpsError, formatSendError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { useCanDisburse, usePayoutRun, useRefreshFinance } from "@/lib/use-finance"

type Driver = PayoutRunDto["drivers"][number]

/** A saved payout can be changed until it has been sent; a driver with no payout yet can be given one. */
const editable = (driver: Driver) => !driver.payout || driver.payout.status === "pending"
const saved = (driver: Driver) => (driver.payout ? String(driver.payout.amountKes) : "")
/** "18,400" and "18 400" are both what people type. */
const amountOf = (text: string) => Number(text.replace(/[,\s]/g, ""))

type Saving = {
  items: { driverProfileId: number; amountKes: number }[]
  /** Every amount on screen, by driver, when the person asked to send them too. */
  send: Record<number, number> | null
}

/**
 * Types each approved driver's amount for a month and saves them as pending. Someone who holds `payouts` can go straight
 * on to send them: the same sheet as the Payouts tab, with its balance check and its hold. Saving alone pays nobody.
 */
export default function PayoutRunScreen() {
  usePageHeader("New payout run")
  const ui = useUi()
  const router = useRouter()
  const client = useOpsClient()
  const refresh = useRefreshFinance()
  const canSend = useCanDisburse()
  const params = useLocalSearchParams<{ month?: string }>()
  const [month, setMonth] = useState(() => (/^\d{4}-(0[1-9]|1[0-2])$/.test(params.month ?? "") ? params.month! : nairobiDay(new Date()).slice(0, 7)))
  // Only what was typed. Everything else shows what's saved, so a refresh never wipes someone's typing.
  const [typed, setTyped] = useState<Record<number, string>>({})
  const guard = useMemo(() => createInFlightGuard(), [])
  const run = usePayoutRun(month)
  const drivers = run.data?.drivers ?? []
  const value = (driver: Driver) => typed[driver.driverProfileId] ?? saved(driver)

  /** The payouts in the send sheet, and the drivers who should have been there but can't be sent to. */
  const [sending, setSending] = useState<{ ids: number[]; leftOut: string[] } | null>(null)
  const [blocked, setBlocked] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: async ({ items }: Saving) => (items.length ? client.payouts.saveRun({ periodMonth: month, items }) : null),
    onSuccess: async (_result, { items, send }) => {
      await refresh()
      setTyped((now) => Object.fromEntries(Object.entries(now).filter(([id]) => !items.some((item) => item.driverProfileId === Number(id)))))
      if (!send) return
      // Only what the server has now is offered, and only if it's what was on screen.
      const now = await run.refetch()
      if (now.isError || !now.data) return setBlocked("Nothing has been sent. We couldn't read the saved amounts back. Try again.")
      const { ready, different } = payoutsToSend(now.data.drivers, send)
      if (!ready.length) return setBlocked(NOTHING_TO_SEND)
      if (different.length) return setBlocked(amountsDiffer(different.map((driver) => driver.name)))
      const going = new Set(ready.map((driver) => driver.driverProfileId))
      setSending({
        ids: ready.map((driver) => driver.payout!.id),
        leftOut: now.data.drivers.filter((driver) => send[driver.driverProfileId] && !going.has(driver.driverProfileId)).map((driver) => driver.name),
      })
    },
    // If only the answer was lost, the amounts are there: show what is saved now.
    onError: () => void refresh(),
    onSettled: () => guard.finish(),
  })

  const open = drivers.filter(editable)
  const changed = open.filter((driver) => typed[driver.driverProfileId] !== undefined && value(driver).trim() !== saved(driver))
  const invalid = changed.filter((driver) => !(amountOf(value(driver)) > 0 && amountOf(value(driver)) <= 1_000_000))
  const filled = open.filter((driver) => amountOf(value(driver)) > 0)
  const total = filled.reduce((sum, driver) => sum + amountOf(value(driver)), 0)
  const submit = (andSend: boolean) => {
    if (invalid.length || !(andSend ? canSend && filled.length : changed.length) || !guard.tryStart()) return
    setBlocked(null)
    save.mutate({
      items: changed.map((driver) => ({ driverProfileId: driver.driverProfileId, amountKes: amountOf(value(driver)) })),
      send: andSend ? Object.fromEntries(filled.map((driver) => [driver.driverProfileId, amountOf(value(driver))])) : null,
    })
  }
  const toPayouts = () => router.dismissTo("/(ops)/finances?tab=payouts" as never)
  const going = drivers.filter((driver) => driver.payout && !driver.hold && canSendPayout(driver.payout.status) && sending?.ids.includes(driver.payout.id))

  if (run.isPending) return <SkeletonPayoutRun />
  return (
    <ShowAmounts>
      <Screen
        refreshing={run.isRefetching}
        onRefresh={() => void run.refetch()}
        footer={
          drivers.length ? (
            <>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ ...typeScale.meta, color: ui.muted }}>{`${filled.length} driver${filled.length === 1 ? "" : "s"}`}</Text>
                <Text style={{ ...typeScale.card, color: ui.moneyText }} numberOfLines={1} adjustsFontSizeToFit>
                  {formatKes(total)}
                </Text>
              </View>
              {canSend ? (
                <>
                  {changed.length ? (
                    <Button
                      sends
                      kind="secondary"
                      label="Save"
                      accessibilityHint="Saves the amounts as pending. Nobody is paid."
                      loading={save.isPending && !save.variables.send}
                      disabled={save.isPending || invalid.length > 0}
                      onPress={() => submit(false)}
                    />
                  ) : null}
                  <Button
                    sends
                    label={changed.length ? "Save and send" : "Review and send"}
                    accessibilityHint="Shows the total and the balance before anything is sent"
                    loading={save.isPending && save.variables.send !== null}
                    disabled={save.isPending || !filled.length || invalid.length > 0}
                    onPress={() => submit(true)}
                  />
                </>
              ) : save.isSuccess && !changed.length ? (
                <Button label="Done" onPress={toPayouts} />
              ) : (
                <Button sends label="Save as pending" loading={save.isPending} disabled={!changed.length || invalid.length > 0} onPress={() => submit(false)} />
              )}
            </>
          ) : undefined
        }
      >
        <MonthStepper
          month={month}
          disabled={save.isPending}
          onChange={(next) => {
            save.reset()
            setBlocked(null)
            setTyped({})
            setMonth(next)
          }}
        />
        <Text style={{ ...typeScale.meta, color: ui.muted }}>
          Approved drivers with payout details. {canSend
            ? "Type each amount, then save it for later or send it now. Nothing is paid until you check the total and hold the button."
            : "Type each amount and save. Nothing is paid until someone sends it from Payouts, and amounts can be changed until then."}
        </Text>
        {run.isError ? <ApiErrorBanner message={formatOpsError(run.error, API_URL)} onRetry={() => void run.refetch()} /> : null}
        {save.error ? <ApiErrorBanner message={`${formatSendError(save.error, API_URL)}${save.variables?.send ? " No money was sent." : ""}`} /> : null}
        {blocked ? <ApiErrorBanner message={blocked} onDismiss={() => setBlocked(null)} /> : null}
        {save.data && !changed.length ? (
          <Notice
            tone={save.data.skipped.length ? "review" : "good"}
            icon={save.data.skipped.length ? "alert-circle" : "check"}
            title={`Saved ${save.data.saved} for ${monthName(month)}`}
            detail={save.data.skipped.length ? `${save.data.skipped.length} not saved: ${save.data.skipped[0]!.reason}` : undefined}
          />
        ) : null}
        {drivers.length ? (
          <Card flush>
            <Divided>
              {drivers.map((driver) => {
                const status = driver.payout ? payoutStatus(driver.payout.status) : null
                const bad = invalid.includes(driver)
                return (
                  <View key={driver.driverProfileId} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 8, minHeight: 64 }}>
                    <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                      <Text style={typeScale.row}>{driver.name}</Text>
                      <Text style={{ ...typeScale.meta, color: ui.muted }}>{`${driver.method === "mpesa" ? "M-Pesa" : (driver.bankName ?? "Bank")} ${driver.destinationMasked ?? ""}`}</Text>
                      {editable(driver) && driver.detailsChangedAt ? (
                        <Text style={{ ...typeScale.meta, fontWeight: "600" }}>{payoutDetailsChangedLabel(driver.detailsChangedAt)}</Text>
                      ) : null}
                      <PayoutHold driver={driver} month={month} canChange={canSend} disabled={save.isPending} />
                      {bad ? <Text style={{ ...typeScale.meta, color: ui.bad }}>Between 1 and 1,000,000</Text> : null}
                    </View>
                    {editable(driver) ? (
                      <Field
                        value={value(driver)}
                        onChangeText={(text) => setTyped((now) => ({ ...now, [driver.driverProfileId]: text }))}
                        placeholder="0"
                        keyboardType="decimal-pad"
                        editable={!save.isPending}
                        error={bad}
                        accessibilityLabel={`Amount in KES for ${driver.name}`}
                        style={{ width: 112, textAlign: "right", fontWeight: "600" }}
                      />
                    ) : (
                      <View style={{ alignItems: "flex-end", gap: 4 }}>
                        <Text style={typeScale.amount}>{driver.payout!.amountKes.toLocaleString("en-KE")}</Text>
                        <Pill label={status!.label} tone={driver.payout!.status === "settled" ? "good" : driver.payout!.status === "processing" ? "review" : "bad"} />
                      </View>
                    )}
                  </View>
                )
              })}
            </Divided>
          </Card>
        ) : run.isError ? null : (
          <EmptyState icon="users" title="No drivers to pay yet" detail="Approved drivers appear here once they add an M-Pesa number or bank account." />
        )}
        <SendPayoutsSheet
          visible={sending !== null}
          batch={going.map((driver) => ({ id: driver.payout!.id, name: driver.name, amountKes: driver.payout!.amountKes, feeKes: driver.payout!.estimatedFeeKes }))}
          changed={going.filter((driver) => driver.detailsChangedAt).map((driver) => driver.name)}
          leftOut={sending?.leftOut}
          month={monthName(month)}
          refreshing={run.isFetching}
          onOpen={() => void run.refetch()}
          onClose={() => setSending(null)}
          // Each driver's status is on the Payouts tab, whether the answer came back or not.
          onSent={() => {
            setSending(null)
            toPayouts()
          }}
        />
      </Screen>
    </ShowAmounts>
  )
}
