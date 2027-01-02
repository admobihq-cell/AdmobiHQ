import { View } from "react-native"
import { Icon, Row, Text, type, useHideAmounts, useUi } from "@workspace/mobile-ui"
import type { DriverPayoutDto } from "@workspace/ops-contracts"

import { formatKes, monthName, payoutKind, payoutLook, plainKes } from "@/lib/driver-payouts"

export function PayoutRow({ payout, onPress }: { payout: DriverPayoutDto; onPress: () => void }) {
  const { hideAll } = useHideAmounts()
  const ui = useUi()
  const look = payoutLook(payout)
  const month = monthName(payout.periodMonth)
  const failed = payoutKind(payout.status) === "failed"
  return (
    <Row
      icon={look.icon}
      tone={look.tone}
      title={month}
      detail={look.label}
      detailTone={look.tone === "good" ? undefined : look.tone}
      accessibilityLabel={`${month}, ${formatKes(payout.amountKes)}, ${look.label}`}
      trailing={
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ ...type.amount, ...(failed ? { color: ui.muted, textDecorationLine: "line-through" } : null) }}>
            {hideAll(plainKes(payout.amountKes))}
          </Text>
          <Icon name="chevron-right" size={18} color={ui.faint} />
        </View>
      }
      onPress={onPress}
    />
  )
}
