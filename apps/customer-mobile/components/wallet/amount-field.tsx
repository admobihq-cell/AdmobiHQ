import { View } from "react-native"
import { DISPLAY, Text, TextInput, radii, type, useUi } from "@workspace/mobile-ui"
import { cleanKes, groupKes } from "@workspace/ops-contracts/wallet"

/** A large KES amount, grouped as you type. Holds the clean string and shows the grouped one. */
export function AmountField({
  value,
  onChange,
  label,
  hint,
  problem,
  decimals = false,
  locked = false,
}: {
  value: string
  onChange: (clean: string) => void
  label: string
  hint: string
  problem?: string | null
  decimals?: boolean
  locked?: boolean
}) {
  const ui = useUi()
  return (
    <View style={{ gap: 8 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          height: 76,
          paddingHorizontal: 18,
          borderRadius: radii.button,
          borderWidth: 1.5,
          borderColor: problem ? ui.bad : locked ? ui.border : ui.ink,
          backgroundColor: locked ? ui.fill : ui.card,
        }}
      >
        <Text style={{ ...type.section, color: ui.muted }}>KES</Text>
        <TextInput
          value={groupKes(value)}
          editable={!locked}
          accessibilityState={{ disabled: locked }}
          onChangeText={(raw) => onChange(cleanKes(raw, decimals))}
          keyboardType={decimals ? "decimal-pad" : "number-pad"}
          placeholder="0"
          placeholderTextColor={ui.muted}
          accessibilityLabel={label}
          accessibilityHint={problem ?? hint}
          style={{ flex: 1, minWidth: 0, fontFamily: DISPLAY, fontSize: 36, fontWeight: "800", color: ui.text, padding: 0 }}
        />
      </View>
      <Text accessibilityLiveRegion="polite" style={{ ...type.meta, color: problem ? ui.onBadSoft : ui.muted }}>
        {problem ?? hint}
      </Text>
    </View>
  )
}
