import { Card, Divided, InfoRow, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { computeBillingTotals, formatKes, type BillingDocumentInput } from "@workspace/ops-contracts"
import { View } from "react-native"

type Totals = Pick<BillingDocumentInput, "lines" | "discountPct" | "taxPct" | "feeLabel" | "feeKes">

/** The rows between the items and the total, added up by the same function as the PDF. */
export function BillingTotalsRows({ doc }: { doc: Totals }) {
  const totals = computeBillingTotals(doc)
  return (
    <Divided>
      <InfoRow label="Subtotal" value={formatKes(totals.subtotalKes)} />
      {totals.discountKes > 0 ? <InfoRow label={`Discount (${doc.discountPct}%)`} value={`−${formatKes(totals.discountKes)}`} /> : null}
      {totals.taxKes > 0 ? <InfoRow label={`Tax (${doc.taxPct}%)`} value={formatKes(totals.taxKes)} /> : null}
      {totals.feeKes > 0 ? <InfoRow label={doc.feeLabel || "Additional fee"} value={formatKes(totals.feeKes)} /> : null}
      <InfoRow label="Total" value={formatKes(totals.totalKes)} tone="money" />
    </Divided>
  )
}

/** The items, then how they add up. */
export function BillingTotalsCard({ doc }: { doc: Totals }) {
  const ui = useUi()
  return (
    <Card flush>
      <Divided>
        {doc.lines.map((line, i) => (
          <View key={i} style={{ flexDirection: "row", gap: 12, paddingHorizontal: 14, paddingVertical: 12 }}>
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={typeScale.row}>{line.description}</Text>
              <Text style={{ ...typeScale.meta, color: ui.muted }}>{lineDetail(line)}</Text>
            </View>
            <Text style={typeScale.amount}>{formatKes(line.quantity * line.unitPriceKes)}</Text>
          </View>
        ))}
        <BillingTotalsRows doc={doc} />
      </Divided>
    </Card>
  )
}

export const lineDetail = (line: BillingDocumentInput["lines"][number]) =>
  `${line.quantity.toLocaleString("en-KE")}${line.unit ? ` ${line.unit}` : ""} at ${formatKes(line.unitPriceKes)}${line.taxable ? "" : " · no tax"}`
