import { useMutation } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"
import { Button, Chip, IconTile, LoadError, Sheet, Text, radii, type, useUi } from "@workspace/mobile-ui"
import { formatKes, type FinanceSummaryDto } from "@workspace/ops-contracts"
import { TOP_UP_MAX_KES, TOP_UP_MIN_KES, kesValue, topUpProblem, topUpSuggestions } from "@workspace/ops-contracts/wallet"

import { AmountField } from "@/components/wallet/amount-field"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { openCheckout, startTopUp } from "@/lib/payments"
import { formatCampaignError } from "@/lib/use-campaigns"

/** Amount, then Paystack's page. Mount it with a new `key` to start from another amount. */
export function TopUpSheet({
  visible,
  onClose,
  summary,
  initialAmount = "",
}: {
  visible: boolean
  onClose: () => void
  summary?: FinanceSummaryDto
  initialAmount?: string
}) {
  const ui = useUi()
  const router = useRouter()
  const getToken = useTokenGetter()
  const [amount, setAmount] = useState(initialAmount)
  const value = kesValue(amount)
  const problem = topUpProblem(value)
  const valid = Number.isFinite(value) && problem === null
  const available = summary ? (summary.availableKes ?? 0) : null

  const pay = useMutation({
    mutationFn: () => startTopUp(getToken, value),
    onSuccess: (start) => {
      onClose()
      void openCheckout(router, start)
    },
  })

  return (
    <Sheet showAmounts
      visible={visible}
      onClose={onClose}
      title="Top up your wallet"
      footer={
        <Button
          sends
          label={valid ? `Pay ${formatKes(value)}` : "Enter an amount"}
          disabled={!valid}
          loading={pay.isPending}
          onPress={() => pay.mutate()}
        />
      }
    >
      <AmountField
        label="Amount in KES"
        value={amount}
        onChange={setAmount}
        problem={problem}
        hint={`Whole shillings, ${formatKes(TOP_UP_MIN_KES)} to ${formatKes(TOP_UP_MAX_KES)}.`}
      />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {topUpSuggestions(summary).map((s) => (
          <Chip
            key={s.amount}
            label={s.label ? `${s.amount.toLocaleString("en-KE")} · ${s.label}` : s.amount.toLocaleString("en-KE")}
            selected={value === s.amount}
            onPress={() => setAmount(String(s.amount))}
          />
        ))}
      </View>
      {available !== null ? (
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            padding: 14,
            borderRadius: radii.button,
            backgroundColor: ui.moneySoft,
          }}
        >
          <Text style={{ ...type.label, fontWeight: "400", color: ui.onMoneySoft }}>
            {valid ? "Wallet after top up" : "Available now"}
          </Text>
          <Text style={{ ...type.section, fontWeight: "800", color: ui.onMoneySoft }}>
            {formatKes(valid ? available + value : available)}
          </Text>
        </View>
      ) : null}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <IconTile icon="lock" />
        <Text style={{ ...type.meta, flex: 1, color: ui.muted }}>
          Pay with M-Pesa or card on Paystack&apos;s secure page. We never see your card details. M-Pesa caps each
          payment, so use a card for large amounts.
        </Text>
      </View>
      {pay.error ? <LoadError message={formatCampaignError(pay.error)} /> : null}
    </Sheet>
  )
}
