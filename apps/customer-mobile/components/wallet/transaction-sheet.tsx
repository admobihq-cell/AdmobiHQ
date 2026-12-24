import { useRouter } from "expo-router"
import { BigAmount, Card, Divided, InfoRow, Sheet } from "@workspace/mobile-ui"
import { SPEND_CATEGORY_LABELS, formatKes, type TransactionDto } from "@workspace/ops-contracts"
import { KIND_LABELS, formatDate } from "@workspace/ops-contracts/billing-format"

export function TransactionSheet({ item, onClose }: { item: TransactionDto | null; onClose: () => void }) {
  const router = useRouter()
  if (!item) return null
  return (
    <Sheet visible onClose={onClose} title={KIND_LABELS[item.kind]}>
      <BigAmount value={item.amountKes} />
      <Card flush>
        <Divided>
          <InfoRow label="Date" value={formatDate(item.occurredAt)} />
          <InfoRow label="Balance after" value={formatKes(item.balanceAfterKes)} />
          <InfoRow label="Description" value={item.description} />
          <InfoRow label="Reference" value={item.reference ?? "None"} />
          {item.campaignId && item.campaignName ? (
            <InfoRow
              label="Campaign"
              value={item.campaignName}
              onPress={() => {
                onClose()
                router.push(`/campaigns/${item.campaignId}`)
              }}
            />
          ) : (
            <InfoRow label="Campaign" value="Not linked to a campaign" />
          )}
          {item.spendCategory ? <InfoRow label="Category" value={SPEND_CATEGORY_LABELS[item.spendCategory]} /> : null}
        </Divided>
      </Card>
    </Sheet>
  )
}
