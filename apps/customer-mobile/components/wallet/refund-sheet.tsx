import { useMutation } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"
import { Button, EmptyState, LoadError, Sheet, Text, TextInput, radii, type, useUi } from "@workspace/mobile-ui"
import { formatKes } from "@workspace/ops-contracts"
import { cleanKes, kesValue } from "@workspace/ops-contracts/wallet"

import { AmountField } from "@/components/wallet/amount-field"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { requestRefund } from "@/lib/payments"
import { formatCampaignError } from "@/lib/use-campaigns"

export function RefundSheet({
  visible,
  onClose,
  availableKes,
}: {
  visible: boolean
  onClose: () => void
  availableKes: number
}) {
  const ui = useUi()
  const router = useRouter()
  const getToken = useTokenGetter()
  const [amount, setAmount] = useState("")
  const [note, setNote] = useState("")
  const value = kesValue(amount)
  const tooMuch = value > availableKes
  const valid = value > 0 && !tooMuch
  const send = useMutation({
    mutationFn: () => requestRefund(getToken, { amountKes: value, note: note.trim() || undefined }),
  })

  if (send.isSuccess) {
    return (
      <Sheet showAmounts
        visible={visible}
        onClose={onClose}
        title="Refund requested"
        footer={
          <>
            <Button
              label="See the request"
              onPress={() => {
                onClose()
                router.push(`/settings/support/${send.data.caseId}`)
              }}
            />
            <Button kind="text" label="Done" onPress={onClose} />
          </>
        }
      >
        <EmptyState
          icon="check"
          title={`${formatKes(value)} on its way to our team`}
          detail="Once they approve it, it can take up to 10 business days to reach the M-Pesa number or card you paid with."
        />
      </Sheet>
    )
  }

  return (
    <Sheet showAmounts
      visible={visible}
      onClose={onClose}
      title="Request a refund"
      footer={
        <Button
          sends
          label={valid ? `Request ${formatKes(value)}` : "Request refund"}
          disabled={!valid}
          loading={send.isPending}
          onPress={() => send.mutate()}
        />
      }
    >
      <Text style={{ ...type.body, color: ui.muted }}>
        Unused credit goes back to the M-Pesa number or card you paid with, after our team approves it. It can take up
        to 10 business days to arrive.
      </Text>
      <AmountField
        label="Refund amount in KES"
        value={amount}
        onChange={setAmount}
        decimals
        problem={tooMuch ? `That's more than you have. You can request up to ${formatKes(availableKes)}.` : null}
        hint={`Up to ${formatKes(availableKes)} available.`}
      />
      <Button
        kind="secondary"
        size="medium"
        label={`Refund all ${formatKes(availableKes)}`}
        onPress={() => setAmount(cleanKes(String(availableKes), true))}
      />
      <View style={{ gap: 6 }}>
        <Text style={type.label}>Note (optional)</Text>
        <TextInput
          value={note}
          onChangeText={setNote}
          maxLength={2000}
          multiline
          accessibilityLabel="Note, optional"
          style={{
            minHeight: 88,
            padding: 14,
            fontSize: 16,
            textAlignVertical: "top",
            borderRadius: radii.button,
            borderWidth: 1,
            borderColor: ui.border,
            backgroundColor: ui.card,
            color: ui.text,
          }}
        />
      </View>
      {send.error ? <LoadError message={formatCampaignError(send.error)} /> : null}
    </Sheet>
  )
}
