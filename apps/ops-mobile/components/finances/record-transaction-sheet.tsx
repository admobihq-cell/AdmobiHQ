import { useMemo, useState } from "react"
import { View } from "react-native"
import { Button, Notice, Sheet, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { OpsApiError } from "@workspace/ops-api-client"
import { useMutation } from "@tanstack/react-query"
import {
  LEDGER_KIND_HELP,
  LEDGER_KIND_LABEL,
  SPEND_CATEGORIES,
  SPEND_CATEGORY_LABELS,
  WALLET_TRANSACTION_KINDS,
  createInFlightGuard,
  moneyOutcomeUnknown,
  parseRecordTransactionForm,
  type RecordOptionsDto,
  type RecordTransactionInput,
  type WalletTransactionKind,
} from "@workspace/ops-contracts"

import { Field, Label } from "@/components/ui"
import { PickerField } from "@/components/finances/picker-field"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { useRefreshFinance } from "@/lib/use-finance"

const NONE = "none"

/**
 * Record a wallet ledger row by hand. The ledger is append-only, so a mistake is corrected with an
 * adjustment, not an edit. The form parses with the same function ops web uses
 * (`parseRecordTransactionForm`); the API still decides. The button is disabled while saving.
 */
export function RecordTransactionSheet({
  visible,
  onClose,
  options,
}: {
  visible: boolean
  onClose: () => void
  options: RecordOptionsDto
}) {
  const ui = useUi()
  const client = useOpsClient()
  const refresh = useRefreshFinance()
  // With no reference, a duplicate tap would write two ledger rows; turn it away synchronously.
  const guard = useMemo(() => createInFlightGuard(), [])
  const [orgId, setOrgId] = useState("")
  const [kind, setKind] = useState<WalletTransactionKind>("top_up")
  const [amount, setAmount] = useState("")
  const [campaignId, setCampaignId] = useState(NONE)
  const [category, setCategory] = useState(NONE)
  const [reference, setReference] = useState("")
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)

  const campaigns = useMemo(() => options.campaigns.filter((c) => String(c.orgId) === orgId), [options.campaigns, orgId])
  const needsCategory = kind === "spend" || kind === "refund"

  const reset = () => {
    setOrgId("")
    setKind("top_up")
    setAmount("")
    setCampaignId(NONE)
    setCategory(NONE)
    setReference("")
    setReason("")
    setError(null)
  }
  const close = () => {
    if (record.isPending) return
    reset()
    onClose()
  }

  const record = useMutation({
    mutationFn: (body: RecordTransactionInput) => client.finance.recordTransaction(body),
    onSuccess: () => {
      void refresh()
      reset()
      onClose()
    },
    onError: (failure) => {
      if (!moneyOutcomeUnknown(failure instanceof OpsApiError ? failure.status : null)) return setError(formatOpsError(failure, API_URL))
      void refresh()
      setError("We didn't get an answer, so this may already be recorded. Check the ledger before you record it again.")
    },
    onSettled: () => guard.finish(),
  })

  function submit() {
    if (!guard.tryStart()) return
    const parsed = parseRecordTransactionForm({
      orgId,
      kind,
      amount,
      campaignId: campaignId === NONE ? null : campaignId,
      category: category === NONE ? null : category,
      reference,
      reason,
    })
    if ("error" in parsed) {
      guard.finish()
      return setError(parsed.error)
    }
    setError(null)
    record.mutate(parsed.data)
  }

  const busy = record.isPending
  return (
    <Sheet showAmounts
      visible={visible}
      onClose={close}
      title="Record a transaction"
      footer={
        <>
          {error ? <Notice title={error} /> : null}
          <Button sends label="Record transaction" loading={busy} onPress={submit} />
          <Button label="Cancel" kind="text" disabled={busy} onPress={close} />
        </>
      }
    >
      <PickerField
        label="Advertiser"
        placeholder="Choose an advertiser"
        options={options.orgs.map((o) => ({ value: String(o.id), label: o.name }))}
        value={orgId}
        onSelect={(next) => {
          setOrgId(next)
          setCampaignId(NONE)
        }}
        disabled={busy}
      />
      <PickerField
        label="Type"
        placeholder="Choose a type"
        options={WALLET_TRANSACTION_KINDS.map((k) => ({ value: k, label: LEDGER_KIND_LABEL[k] }))}
        value={kind}
        onSelect={(next) => setKind(next as WalletTransactionKind)}
        disabled={busy}
      />
      <View style={{ gap: 6 }}>
        <View>
          <Label>Amount in KES</Label>
          <Field value={amount} onChangeText={setAmount} placeholder="0" keyboardType="numbers-and-punctuation" accessibilityLabel="Amount in KES" editable={!busy} />
        </View>
        <Text style={{ ...typeScale.meta, color: ui.muted }}>{LEDGER_KIND_HELP[kind]}</Text>
      </View>
      <PickerField
        label="Campaign (optional)"
        title="Campaign"
        placeholder={orgId ? "None" : "Choose an advertiser first"}
        options={[{ value: NONE, label: "None" }, ...campaigns.map((c) => ({ value: String(c.id), label: c.name }))]}
        value={campaignId}
        onSelect={setCampaignId}
        disabled={busy || !orgId}
      />
      <PickerField
        label={needsCategory ? "Category" : "Category (optional)"}
        title="Category"
        placeholder="None"
        options={[{ value: NONE, label: "None" }, ...SPEND_CATEGORIES.map((c) => ({ value: c, label: SPEND_CATEGORY_LABELS[c] }))]}
        value={category}
        onSelect={setCategory}
        disabled={busy}
      />
      <View>
        <Label>Reference (optional)</Label>
        <Field
          value={reference}
          onChangeText={setReference}
          placeholder="M-Pesa code or invoice number"
          accessibilityLabel="Reference"
          autoCapitalize="characters"
          editable={!busy}
        />
      </View>
      <View>
        <Label>Reason</Label>
        <Field
          value={reason}
          onChangeText={setReason}
          placeholder="Why this entry is being made"
          accessibilityLabel="Reason"
          autoCapitalize="sentences"
          multiline
          style={{ minHeight: 76 }}
          editable={!busy}
        />
      </View>
    </Sheet>
  )
}
