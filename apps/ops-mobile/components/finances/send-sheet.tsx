import { useMutation, useQuery } from "@tanstack/react-query"
import { Button, Card, Divided, InfoRow, Notice, Sheet, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { OpsApiError } from "@workspace/ops-api-client"
import {
  createInFlightGuard,
  disburseBalanceCheck,
  disburseReceiptTitle,
  formatKes,
  moneyOutcomeUnknown,
  parseBalanceShortBody,
  settleDisburse,
  type DisburseBatchItem,
  type DisburseOutcome,
} from "@workspace/ops-contracts"
import { useEffect, useMemo, useState } from "react"
import { View } from "react-native"

import { HoldButton } from "@/components/finances/hold-button"
import { ListRow } from "@/components/app/list-row"
import { SectionLabel } from "@/components/app/section-label"
import { StatCard } from "@/components/ui/stat-card"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { useRefreshFinance } from "@/lib/use-finance"

const drivers = (count: number) => `${count} driver${count === 1 ? "" : "s"}`

/**
 * Sends the chosen payouts through Paystack Transfers. The money leaves as soon as it's confirmed, so
 * the live balance is read each time this opens, sending waits until it covers the total and fees, and
 * it takes a hold. The receipt says exactly what was and wasn't sent. When no answer comes back it says
 * so, rather than "try again": the server sends each payout once however often it's asked, but the
 * person should look before sending more. Only offered to people who hold `payouts`.
 */
export function SendPayoutsSheet({
  visible,
  onClose,
  batch: chosen,
  changed,
  month,
  refreshing,
  onOpen,
  leftOut = [],
  onSent,
}: {
  visible: boolean
  onClose: () => void
  batch: DisburseBatchItem[]
  /** Drivers in the batch who changed where their money goes in the last 30 days. */
  changed: string[]
  /** "November 2026". */
  month: string
  /** The amounts are being read again, so they may be about to change. */
  refreshing: boolean
  /** Reads the amounts again, so what is confirmed is what will be sent. */
  onOpen: () => void
  /** Drivers this was meant for who can't be sent to now. */
  leftOut?: string[]
  /** Called instead of `onClose` once something was sent, or may have been. */
  onSent?: () => void
}) {
  const ui = useUi()
  const client = useOpsClient()
  const refresh = useRefreshFinance()
  const guard = useMemo(() => createInFlightGuard(), [])
  const [receipt, setReceipt] = useState<DisburseOutcome | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [unknown, setUnknown] = useState(false)

  const totalKes = chosen.reduce((sum, row) => sum + row.amountKes, 0)
  const feesKes = chosen.reduce((sum, row) => sum + row.feeKes, 0)

  useEffect(() => {
    if (visible) onOpen()
  }, [visible])

  // Read fresh each time the sheet opens. No retry: a balance that can't be read pauses sending.
  const balance = useQuery({
    queryKey: ["ops-finance", "disburse-balance"],
    queryFn: () => client.finance.paystackBalance(),
    enabled: visible && receipt === null && !unknown,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  })
  const checking = balance.isFetching
  // After a failed refetch the last good value stays in `data`, which must not let a send through.
  const balanceKes = balance.status === "success" && !checking ? balance.data.balanceKes : null
  const check = disburseBalanceCheck(balanceKes, totalKes, feesKes)

  const send = useMutation({
    mutationFn: async (batch: DisburseBatchItem[]) => settleDisburse(batch, await client.payouts.disburse(batch.map((row) => row.id))),
    onSuccess: (outcome) => {
      setReceipt(outcome)
      void refresh()
    },
    onError: (failure) => {
      const status = failure instanceof OpsApiError ? failure.status : null
      if (moneyOutcomeUnknown(status)) {
        setUnknown(true)
        void refresh()
        return
      }
      // The balance can drop between the check and the send. Show the API's own numbers when it says so.
      const short = failure instanceof OpsApiError && status === 402 ? parseBalanceShortBody(failure.body) : null
      setError(
        short
          ? `The Paystack balance is ${formatKes(short.balanceKes)}, and ${formatKes(short.requiredKes)} is needed. Top it up first.`
          : formatOpsError(failure, API_URL),
      )
      void balance.refetch()
    },
    onSettled: () => guard.finish(),
  })
  const busy = send.isPending
  const ready = chosen.length > 0 && !checking && !refreshing && check.state === "ok"

  const submit = () => {
    if (!ready || !guard.tryStart()) return
    setError(null)
    send.mutate(chosen)
  }
  // Closing mid-send would hide the answer, so it waits.
  const close = () => {
    if (busy) return
    const tried = receipt !== null || unknown
    setReceipt(null)
    setUnknown(false)
    setError(null)
    if (tried && onSent) onSent()
    else onClose()
  }

  if (receipt) return <Receipt receipt={receipt} month={month} visible={visible} onClose={close} />
  if (unknown) {
    return (
      <Sheet showAmounts visible={visible} onClose={close} title="We didn't get an answer" footer={<Button label="Check the payouts" onPress={close} />}>
        <Text style={typeScale.body}>
          The payouts may or may not have been sent. Check each driver&rsquo;s status first: anything marked Sending or Settled has gone. One still
          Pending can be sent again. A payout already on its way is never sent twice.
        </Text>
      </Sheet>
    )
  }
  return (
    <Sheet showAmounts
      visible={visible}
      onClose={close}
      title="Send payouts"
      footer={
        <>
          {check.state === "short" && !checking ? (
            <Button label="Choose fewer drivers" kind="secondary" onPress={close} />
          ) : (
            <>
              <HoldButton label={`Send ${formatKes(totalKes)}`} loading={busy} disabled={!ready} onConfirm={submit} />
              <Button label="Cancel" kind="text" disabled={busy} onPress={close} />
            </>
          )}
        </>
      }
    >
      <Text style={{ ...typeScale.body, color: ui.muted }}>{`${month} · ${drivers(chosen.length)}`}</Text>
      {error ? <Notice title={error} /> : null}
      {!checking && check.state === "short" ? (
        <Notice icon="alert-triangle" title={`The Paystack balance is ${formatKes(check.shortByKes)} short. Top it up, or go back and tick fewer drivers.`} />
      ) : null}
      {!checking && check.state === "unavailable" ? (
        <Notice icon="alert-triangle" title="We can't read the Paystack balance, so sending is paused." detail="Tap to check again." onPress={() => void balance.refetch()} />
      ) : null}
      {leftOut.length ? <Notice tone="review" icon="alert-circle" title={`Not included: ${leftOut.join(", ")}`} detail="They weren't saved, or their payouts are on hold." /> : null}
      {changed.length ? (
        <Notice
          tone="review"
          icon="alert-circle"
          title={`${changed.join(", ")} recently changed where payouts go`}
          detail="Check with them first if you weren't expecting it."
        />
      ) : null}
      <Card flush>
        <Divided>
          <InfoRow label="Total to drivers" value={formatKes(totalKes)} tone="money" />
          <InfoRow label="Estimated Paystack fees" value={formatKes(feesKes)} />
          <InfoRow label="Paystack balance now" value={checking ? "Checking…" : balanceKes === null ? "Not available" : formatKes(balanceKes)} />
          {balanceKes === null ? null : check.state === "short" ? (
            <InfoRow label="Short by" value={formatKes(check.shortByKes)} tone="bad" />
          ) : (
            <InfoRow label="Balance after sending" value={formatKes(balanceKes - totalKes - feesKes)} />
          )}
        </Divided>
      </Card>
      <Text style={{ ...typeScale.meta, color: ui.muted }}>These payouts move to Sending and Paystack pays the drivers. A receipt follows with anything that wasn&rsquo;t sent.</Text>
    </Sheet>
  )
}

function Receipt({ receipt, month, visible, onClose }: { receipt: DisburseOutcome; month: string; visible: boolean; onClose: () => void }) {
  const ui = useUi()
  const { sent, skipped } = receipt
  return (
    <Sheet showAmounts visible={visible} onClose={onClose} title={disburseReceiptTitle(receipt)} footer={<Button label="Done" onPress={onClose} />}>
      <Text style={{ ...typeScale.body, color: ui.muted }}>{`${month} · receipt`}</Text>
      <View style={{ flexDirection: "row", gap: 10 }}>
        {sent.length > 0 ? <StatCard tone="good" label={`Sent · ${drivers(sent.length)}`} value={formatKes(receipt.totalKes)} /> : null}
        {skipped.length > 0 ? (
          <StatCard tone="bad" label={`Not sent · ${drivers(skipped.length)}`} value={formatKes(skipped.reduce((sum, row) => sum + row.amountKes, 0))} />
        ) : null}
      </View>
      <Text style={{ ...typeScale.meta, color: ui.muted }}>
        {sent.length > 0 ? `Estimated Paystack fees on what was sent: ${formatKes(receipt.feesKes)}` : "No money left the Paystack balance."}
      </Text>
      {skipped.length > 0 ? (
        <>
          <SectionLabel title="Not sent" />
          <Card flush>
            <Divided>
              {skipped.map((row, i) => (
                <ListRow key={i} title={row.name} subtitle={row.reason} subtitleLines={3} subtitleBad amount={formatKes(row.amountKes)} />
              ))}
            </Divided>
          </Card>
        </>
      ) : null}
      {sent.length > 0 ? (
        <>
          <SectionLabel title="Sent" />
          <Card flush>
            <Divided>
              {sent.map((row) => (
                <InfoRow key={row.id} label={row.name} value={formatKes(row.amountKes)} />
              ))}
            </Divided>
          </Card>
        </>
      ) : null}
    </Sheet>
  )
}
