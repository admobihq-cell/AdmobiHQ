import { Row, useHideAmounts, type IconName, type Tone } from "@workspace/mobile-ui"
import type { TransactionDto, WalletTransactionKind } from "@workspace/ops-contracts"
import { KIND_LABELS } from "@workspace/ops-contracts/billing-format"
import { shortTimestamp } from "@workspace/ops-contracts/campaign-flight"

const LOOK: Record<WalletTransactionKind, { icon: IconName; tone: Tone }> = {
  top_up: { icon: "arrow-up", tone: "good" },
  spend: { icon: "play", tone: "money" },
  refund: { icon: "corner-down-left", tone: "good" },
  adjustment: { icon: "sliders", tone: "neutral" },
  cash_refund: { icon: "arrow-down", tone: "neutral" },
}

/** "+100,000" or "−3,400": the sign carries the direction, never colour alone. */
export const signedAmount = (kes: number) =>
  `${kes < 0 ? "−" : "+"}${Math.abs(kes).toLocaleString("en-KE", { maximumFractionDigits: 2 })}`

export function TransactionRow({ item, onPress }: { item: TransactionDto; onPress: () => void }) {
  const { hideAll } = useHideAmounts()
  const look = LOOK[item.kind]
  return (
    <Row
      icon={look.icon}
      tone={look.tone}
      title={item.campaignName ? `${item.description} · ${item.campaignName}` : item.description}
      detail={`${shortTimestamp(item.occurredAt)} · ${KIND_LABELS[item.kind]}`}
      value={hideAll(signedAmount(item.amountKes))}
      valueTone={item.amountKes > 0 ? "good" : undefined}
      onPress={onPress}
    />
  )
}
