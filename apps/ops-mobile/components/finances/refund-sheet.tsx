import { useMutation } from "@tanstack/react-query"
import { Button, Notice, Sheet, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { OpsApiError } from "@workspace/ops-api-client"
import { createInFlightGuard, formatKes, moneyOutcomeUnknown, refundFormError, refundOutcome, type RecordOptionsDto } from "@workspace/ops-contracts"
import { useMemo, useState } from "react"
import { View } from "react-native"

import { HoldButton } from "@/components/finances/hold-button"
import { PickerField } from "@/components/finances/picker-field"
import { Field, Label } from "@/components/ui"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { useRefreshFinance } from "@/lib/use-finance"

/**
 * Refunds unused credit to the advertiser's original M-Pesa number or card. The API decides the split
 * across payments and refuses more than the available balance; the form checks the same rules as ops web.
 * Refunds carry no idempotency key, so one hold sends one, and when no answer comes back the form
 * doesn't offer to send it again.
 */
export function RefundSheet({ visible, onClose, orgs }: { visible: boolean; onClose: () => void; orgs: RecordOptionsDto["orgs"] }) {
  const ui = useUi()
  const client = useOpsClient()
  const refresh = useRefreshFinance()
  const guard = useMemo(() => createInFlightGuard(), [])
  const [orgId, setOrgId] = useState("")
  const [amount, setAmount] = useState("")
  const [reason, setReason] = useState("")

  const refund = useMutation({
    mutationFn: (body: { orgId: number; amountKes: number; reason: string }) => client.finance.refund(body),
    onSettled: () => {
      guard.finish()
      void refresh()
    },
  })
  const busy = refund.isPending
  const close = () => {
    if (busy) return
    refund.reset()
    setOrgId("")
    setAmount("")
    setReason("")
    onClose()
  }

  const amountKes = Number(amount)
  const problem = refundFormError({ orgId, amount, reason })
  const untouched = !orgId && !amount && !reason
  const submit = () => {
    if (problem || !guard.tryStart()) return
    refund.mutate({ orgId: Number(orgId), amountKes, reason: reason.trim() })
  }

  const org = orgs.find((item) => String(item.id) === orgId)?.name ?? "the advertiser"
  if (refund.data) {
    const count = refund.data.refundIds.length
    const outcome = refundOutcome(refund.data)
    if (!outcome.ok) {
      return (
        <Sheet showAmounts visible={visible} onClose={close} title="Refund not completed" footer={<Button label="Close" onPress={close} />}>
          <Text style={typeScale.body}>{outcome.title}</Text>
        </Sheet>
      )
    }
    return (
      <Sheet showAmounts visible={visible} onClose={close} title="Refund sent" footer={<Button label="Done" onPress={close} />}>
        <Text style={typeScale.body}>
          {`${formatKes(amountKes)} is on its way back to ${org}, across ${count} payment${count === 1 ? "" : "s"}. Paystack can take up to 10 business days.`}
        </Text>
      </Sheet>
    )
  }
  if (refund.error && moneyOutcomeUnknown(refund.error instanceof OpsApiError ? refund.error.status : null)) {
    return (
      <Sheet showAmounts visible={visible} onClose={close} title="We didn't get an answer" footer={<Button label="Close" onPress={close} />}>
        <Text style={typeScale.body}>
          {`The refund of ${formatKes(amountKes)} to ${org} may or may not have gone through. Look for it in the Ledger before you send another, or they could be paid twice.`}
        </Text>
      </Sheet>
    )
  }
  return (
    <Sheet showAmounts
      visible={visible}
      onClose={close}
      title="Refund unused credit"
      footer={
        <>
          <HoldButton label={amountKes > 0 ? `Refund ${formatKes(amountKes)}` : "Refund"} loading={busy} disabled={problem !== null} onConfirm={submit} />
          <Button label="Cancel" kind="text" disabled={busy} onPress={close} />
        </>
      }
    >
      <Text style={{ ...typeScale.meta, color: ui.muted }}>
        Goes back to the original M-Pesa number or card, newest payment first. The balance drops now. Money paid by bank transfer is refunded by
        hand and recorded as &ldquo;Refund to payer&rdquo;.
      </Text>
      {refund.error ? <Notice title={formatOpsError(refund.error, API_URL)} /> : null}
      <PickerField
        label="Advertiser"
        placeholder="Choose an advertiser"
        options={orgs.map((item) => ({ value: String(item.id), label: item.name }))}
        value={orgId}
        onSelect={setOrgId}
        disabled={busy}
      />
      <View>
        <Label>Amount in KES</Label>
        <Field value={amount} onChangeText={setAmount} placeholder="0" keyboardType="decimal-pad" accessibilityLabel="Amount in KES" editable={!busy} />
      </View>
      <View>
        <Label>Reason</Label>
        <Field
          value={reason}
          onChangeText={setReason}
          placeholder="Support case #123: unused credit"
          accessibilityLabel="Reason"
          autoCapitalize="sentences"
          multiline
          style={{ minHeight: 76 }}
          editable={!busy}
        />
      </View>
      {problem && !untouched ? <Text style={{ ...typeScale.meta, color: ui.muted }}>{problem}</Text> : null}
    </Sheet>
  )
}
