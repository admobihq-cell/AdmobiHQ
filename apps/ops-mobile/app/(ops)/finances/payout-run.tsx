import { useMutation } from "@tanstack/react-query"
import { Button, Card, Divided, EmptyState, Notice, Pill, Screen, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { createInFlightGuard, formatKes, nairobiDay, payoutDetailsChangedLabel, payoutStatus } from "@workspace/ops-contracts"
import type { PayoutRunDto } from "@workspace/ops-api-client"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useMemo, useState } from "react"
import { View } from "react-native"

import { SkeletonPayoutRun } from "@/components/app/skeleton"
import { MonthStepper, monthName } from "@/components/finances/month-stepper"
import { PayoutHold } from "@/components/finances/payout-hold"
import { Field } from "@/components/ui"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { useCanDisburse, usePayoutRun, useRefreshFinance } from "@/lib/use-finance"

type Driver = PayoutRunDto["drivers"][number]

/** A saved payout can be changed until it has been sent; a driver with no payout yet can be given one. */
const editable = (driver: Driver) => !driver.payout || driver.payout.status === "pending"
const saved = (driver: Driver) => (driver.payout ? String(driver.payout.amountKes) : "")
/** "18,400" and "18 400" are both what people type. */
const amountOf = (text: string) => Number(text.replace(/[,\s]/g, ""))

/**
 * Types each approved driver's amount for a month and saves them as pending. Nothing is paid here:
 * sending is on the Payouts tab, for people who hold `payouts`.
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

  const save = useMutation({
    mutationFn: (items: { driverProfileId: number; amountKes: number }[]) => client.payouts.saveRun({ periodMonth: month, items }),
    onSuccess: async (_result, items) => {
      await refresh()
      setTyped((now) => Object.fromEntries(Object.entries(now).filter(([id]) => !items.some((item) => item.driverProfileId === Number(id)))))
    },
    onSettled: () => guard.finish(),
  })

  const open = drivers.filter(editable)
  const changed = open.filter((driver) => typed[driver.driverProfileId] !== undefined && value(driver).trim() !== saved(driver))
  const invalid = changed.filter((driver) => !(amountOf(value(driver)) > 0 && amountOf(value(driver)) <= 1_000_000))
  const filled = open.filter((driver) => amountOf(value(driver)) > 0)
  const total = filled.reduce((sum, driver) => sum + amountOf(value(driver)), 0)
  const submit = () => {
    if (!changed.length || invalid.length || !guard.tryStart()) return
    save.mutate(changed.map((driver) => ({ driverProfileId: driver.driverProfileId, amountKes: amountOf(value(driver)) })))
  }

  if (run.isPending) return <SkeletonPayoutRun />
  return (
    <Screen
      refreshing={run.isRefetching}
      onRefresh={() => void run.refetch()}
      footer={
        drivers.length ? (
          <>
            <View style={{ flex: 1 }}>
              <Text style={{ ...typeScale.meta, color: ui.muted }}>{`${filled.length} driver${filled.length === 1 ? "" : "s"}`}</Text>
              <Text style={{ ...typeScale.card, color: ui.moneyText }}>{formatKes(total)}</Text>
            </View>
            {save.isSuccess && !changed.length ? (
              <Button label={canSend ? "Go to payouts" : "Done"} onPress={() => router.dismissTo("/(ops)/finances?tab=payouts" as never)} />
            ) : (
              <Button label="Save as pending" loading={save.isPending} disabled={!changed.length || invalid.length > 0} onPress={submit} />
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
          setTyped({})
          setMonth(next)
        }}
      />
      <Text style={{ ...typeScale.meta, color: ui.muted }}>
        Approved drivers with payout details. Type each amount and save. Nothing is paid until someone sends it from Payouts, and amounts can be changed until then.
      </Text>
      {run.isError ? <ApiErrorBanner message={formatOpsError(run.error, API_URL)} onRetry={() => void run.refetch()} /> : null}
      {save.error ? <ApiErrorBanner message={formatOpsError(save.error, API_URL)} /> : null}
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
    </Screen>
  )
}
