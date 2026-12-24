import { View } from "react-native"
import { Icon, IconButton, TextInput, radii, useUi } from "@workspace/mobile-ui"

export function SearchField({
  value,
  onChange,
  placeholder,
  label,
  autoFocus = false,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  label: string
  autoFocus?: boolean
}) {
  const ui = useUi()
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        height: 52,
        paddingLeft: 14,
        paddingRight: 4,
        borderRadius: radii.button,
        backgroundColor: ui.fill,
      }}
    >
      <Icon name="search" size={18} color={ui.muted} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={ui.muted}
        accessibilityLabel={label}
        autoFocus={autoFocus}
        autoCorrect={false}
        returnKeyType="search"
        style={{ flex: 1, minWidth: 0, fontSize: 16, color: ui.text }}
      />
      {value ? <IconButton icon="x" label="Clear search" size={44} onPress={() => onChange("")} /> : null}
    </View>
  )
}
