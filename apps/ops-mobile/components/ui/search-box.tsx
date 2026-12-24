import { Icon, TextInput, radii, useUi } from "@workspace/mobile-ui"
import type { ReactNode } from "react"
import { View } from "react-native"

/** A search field, with the list's own buttons (add, export) beside it. */
export function SearchBox({
  value,
  onChange,
  placeholder = "Search",
  autoFocus = false,
  children,
}: {
  value: string
  onChange: (text: string) => void
  placeholder?: string
  autoFocus?: boolean
  children?: ReactNode
}) {
  const ui = useUi()
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <View
        style={{
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          height: 44,
          paddingHorizontal: 12,
          borderRadius: radii.compact,
          borderWidth: 1,
          borderColor: ui.border,
          backgroundColor: ui.card,
        }}
      >
        <Icon name="search" size={18} color={ui.faint} />
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          accessibilityLabel={placeholder}
          autoFocus={autoFocus}
          style={{ flex: 1, fontSize: 15, height: 42, paddingVertical: 0 }}
          autoCapitalize="none"
          autoCorrect={false}
          clearButtonMode="while-editing"
          returnKeyType="search"
        />
      </View>
      {children}
    </View>
  )
}
