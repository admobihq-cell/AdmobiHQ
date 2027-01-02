import { Button, Icon, Notice, Sheet, Text, type as typeScale } from "@workspace/mobile-ui"
import { billingLineSchema, formatKes, type BillingLine } from "@workspace/ops-contracts"
import { useState } from "react"
import { Pressable, View } from "react-native"

import { Field, Label } from "@/components/ui"

const toNumber = (text: string) => (text.trim() === "" ? NaN : Number(text.replace(/[,\s]/g, "")))

/** One item on a quote or invoice. Nothing changes on the document until it's saved here. */
export function LineSheet({
  visible,
  line,
  isNew,
  onClose,
  onSave,
  onDuplicate,
  onMoveUp,
  onRemove,
}: {
  visible: boolean
  line: BillingLine
  isNew: boolean
  onClose: () => void
  onSave: (line: BillingLine) => void
  onDuplicate: () => void
  onMoveUp?: () => void
  onRemove: () => void
}) {
  const [description, setDescription] = useState(line.description)
  const [quantity, setQuantity] = useState(String(line.quantity))
  const [unit, setUnit] = useState(line.unit)
  const [price, setPrice] = useState(line.unitPriceKes ? String(line.unitPriceKes) : "")
  const [taxable, setTaxable] = useState(line.taxable)
  const [problem, setProblem] = useState<string | null>(null)
  const amount = toNumber(quantity) * toNumber(price)

  const submit = () => {
    if (!Number.isFinite(amount)) return setProblem("Type a quantity and a price as numbers.")
    const parsed = billingLineSchema.safeParse({ description, unit, quantity: toNumber(quantity), unitPriceKes: toNumber(price), taxable })
    if (parsed.success) onSave(parsed.data)
    else setProblem(parsed.error.issues[0]?.message ?? "Check this item")
  }
  return (
    <Sheet showAmounts
      visible={visible}
      onClose={onClose}
      title={isNew ? "Add an item" : "Edit item"}
      footer={
        <>
          {problem ? <Notice title={problem} /> : null}
          <Button label={Number.isFinite(amount) && amount > 0 ? `${isNew ? "Add" : "Save"} · ${formatKes(amount)}` : isNew ? "Add" : "Save"} onPress={submit} />
        </>
      }
    >
      <View>
        <Label>Description</Label>
        <Field value={description} onChangeText={setDescription} placeholder="7 days on Westlands taxis" accessibilityLabel="Description" autoCapitalize="sentences" maxLength={300} />
      </View>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Label>Quantity</Label>
          <Field value={quantity} onChangeText={setQuantity} keyboardType="decimal-pad" accessibilityLabel="Quantity" />
        </View>
        <View style={{ flex: 1 }}>
          <Label>Unit (optional)</Label>
          <Field value={unit} onChangeText={setUnit} placeholder="days" accessibilityLabel="Unit" maxLength={30} />
        </View>
      </View>
      <View>
        <Label>Price for one, in KES</Label>
        <Field value={price} onChangeText={setPrice} placeholder="0" keyboardType="decimal-pad" accessibilityLabel="Price for one, in KES" />
      </View>
      <Pressable
        onPress={() => setTaxable(!taxable)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: taxable }}
        style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }}
      >
        <Icon name={taxable ? "check-square" : "square"} size={22} />
        <Text style={typeScale.body}>Tax applies to this item</Text>
      </Pressable>
      {isNew ? null : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {onMoveUp ? <Button size="medium" kind="secondary" icon="arrow-up" label="Move up" onPress={onMoveUp} /> : null}
          <Button size="medium" kind="secondary" icon="copy" label="Duplicate" onPress={onDuplicate} />
          <Button size="medium" kind="dangerSoft" icon="trash-2" label="Remove" onPress={onRemove} />
        </View>
      )}
    </Sheet>
  )
}
