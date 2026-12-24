import { View } from "react-native"
import { Text, radii, type, useUi } from "@workspace/mobile-ui"

/** On every figure nothing records yet, so an example never passes for the driver's own number. */
export function SampleTag() {
  const ui = useUi()
  return (
    <View style={{ borderWidth: 1, borderStyle: "dashed", borderColor: ui.faint, borderRadius: radii.pill, paddingHorizontal: 8, paddingVertical: 1 }}>
      <Text style={{ ...type.small, color: ui.muted }}>Sample</Text>
    </View>
  )
}
