import { Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import type { ReactNode } from "react"
import { View } from "react-native"

/** The small capitals over a group, with an optional note or controls on the right. */
export function SectionLabel({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  const ui = useUi()
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6, minHeight: 20 }}>
      <Text
        style={{ ...typeScale.small, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase", color: ui.muted, flexGrow: 1 }}
        accessibilityRole="header"
      >
        {title}
      </Text>
      {detail ? <Text style={{ ...typeScale.meta, color: ui.muted, flexShrink: 1, textAlign: "right" }}>{detail}</Text> : null}
      {children}
    </View>
  )
}
