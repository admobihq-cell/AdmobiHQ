import { useMutation } from "@tanstack/react-query"
import { Button, Notice, Sheet, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { OpsApiError } from "@workspace/ops-api-client"
import {
  BILLING_PAYMENT_METHODS,
  BILLING_PAYMENT_METHOD_LABELS,
  createInFlightGuard,
  formatKes,
  moneyOutcomeUnknown,
  nairobiDay,
  recordBillingPaymentSchema,
  type BillingDocumentDto,
  type BillingPaymentMethod,
  type RecordBillingPaymentInput,
} from "@workspace/ops-contracts"
import { useMemo, useState } from "react"
import { View } from "react-native"

import { PickerField } from "@/components/finances/picker-field"
import { Field, Label } from "@/components/ui"
import { DateField } from "@/components/ui/date-field"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"

/** Notes money that arrived for an invoice. A record only: it never touches the wallet, and it can't be removed. */
export function PaymentSheet({
  visible,
  doc,
  onClose,
  onRecorded,
  onUnsure,
}: {
  visible: boolean
  doc: BillingDocumentDto
  onClose: () => void
  onRecorded: (doc: BillingDocumentDto) => void
  /** No answer came back: read the invoice again to see whether it was recorded. */
  onUnsure: () => void
}) {
  const ui = useUi()
  const client = useOpsClient()
  const guard = useMemo(() => createInFlightGuard(), [])
  // The whole balance unless something else is typed.
  const [typed, setTyped] = useState<string | null>(null)
  const [method, setMethod] = useState<BillingPaymentMethod>("bank")
  const [reference, setReference] = useState("")
  const [paidOn, setPaidOn] = useState(() => nairobiDay(new Date()))
  const [problem, setProblem] = useState<string | null>(null)
  const amount = typed ?? String(doc.balanceKes)

  const record = useMutation({
    mutationFn: (body: RecordBillingPaymentInput) => client.billingDocuments.recordPayment(doc.id, body),
    onSuccess: (next) => {
      onRecorded(next)
      setTyped(null)
      setReference("")
      onClose()
    },
    onError: (failure) => {
      if (!moneyOutcomeUnknown(failure instanceof OpsApiError ? failure.status : null)) return setProblem(formatOpsError(failure, API_URL))
      onUnsure()
      setProblem("We didn't get an answer, so this may already be recorded. Close this and check the payments before you try again.")
    },
    onSettled: () => guard.finish(),
  })
  const busy = record.isPending
  const submit = () => {
    const parsed = recordBillingPaymentSchema.safeParse({ amountKes: Number(amount.replace(/[,\s]/g, "")), method, reference, paidOn, note: "" })
    if (!parsed.success) return setProblem(parsed.error.issues[0]?.message ?? "Check the amount")
    if (!guard.tryStart()) return
    setProblem(null)
    record.mutate(parsed.data)
  }
  const close = () => {
    if (busy) return
    setProblem(null)
    onClose()
  }
  return (
    <Sheet showAmounts
      visible={visible}
      onClose={close}
      title="Record a payment"
      footer={
        <>
          {problem ? <Notice title={problem} /> : null}
          <Button sends label="Record payment" loading={busy} onPress={submit} />
          <Button label="Cancel" kind="text" disabled={busy} onPress={close} />
        </>
      }
    >
      <Text style={{ ...typeScale.meta, color: ui.muted }}>{`${formatKes(doc.balanceKes)} still to pay on ${doc.number}. This only records money you already received.`}</Text>
      <View>
        <Label>Amount in KES</Label>
        <Field value={amount} onChangeText={setTyped} keyboardType="decimal-pad" accessibilityLabel="Amount in KES" editable={!busy} />
      </View>
      <PickerField
        label="Paid by"
        placeholder="Choose"
        options={BILLING_PAYMENT_METHODS.map((value) => ({ value, label: BILLING_PAYMENT_METHOD_LABELS[value] }))}
        value={method}
        onSelect={(next) => setMethod(next as BillingPaymentMethod)}
        disabled={busy}
      />
      <DateField label="Received on" value={paidOn} onChange={setPaidOn} disabled={busy} />
      <View>
        <Label>Reference (optional)</Label>
        <Field value={reference} onChangeText={setReference} placeholder="M-Pesa code or bank reference" accessibilityLabel="Reference" autoCapitalize="characters" editable={!busy} />
      </View>
    </Sheet>
  )
}
