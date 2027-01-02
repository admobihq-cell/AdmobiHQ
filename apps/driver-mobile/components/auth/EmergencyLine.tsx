import { Linking } from "react-native"
import { Text, type, useUi } from "@workspace/mobile-ui"

/** SOS needs an account, so someone who was signed out must find help here. */
export function EmergencyLine() {
  const ui = useUi()
  return (
    <Text
      accessibilityRole="link"
      accessibilityLabel="If someone is hurt or in danger, call 999 first. Police, ambulance, fire"
      onPress={() => void Linking.openURL("tel:999")}
      style={{ ...type.body, color: ui.text, textAlign: "center", paddingVertical: 10 }}
    >
      If someone is hurt or in danger, <Text style={{ ...type.body, color: ui.text, fontWeight: "600", textDecorationLine: "underline" }}>call 999</Text> first: police, ambulance, fire.
    </Text>
  )
}
