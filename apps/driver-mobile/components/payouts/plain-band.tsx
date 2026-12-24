import type { ReactNode } from "react"
import { View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { EDGE, radii, useUi } from "@workspace/mobile-ui"

/** The band without the terracotta: that colour is for money coming in, never for a problem or a blank. */
export function PlainBand({ children }: { children: ReactNode }) {
  const ui = useUi()
  const insets = useSafeAreaInsets()
  return (
    <View
      style={{
        backgroundColor: ui.card,
        borderBottomLeftRadius: radii.sheet,
        borderBottomRightRadius: radii.sheet,
        borderWidth: 1,
        borderTopWidth: 0,
        borderColor: ui.border,
        paddingTop: insets.top + 14,
        paddingHorizontal: EDGE,
        paddingBottom: 18,
        gap: 18,
      }}
    >
      {children}
    </View>
  )
}
