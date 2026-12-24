import {
  InstrumentSans_400Regular,
  InstrumentSans_500Medium,
  InstrumentSans_600SemiBold,
  InstrumentSans_700Bold,
} from "@expo-google-fonts/instrument-sans"
import { SchibstedGrotesk_700Bold, SchibstedGrotesk_800ExtraBold } from "@expo-google-fonts/schibsted-grotesk"
import { useFonts } from "expo-font"
import { createContext, useContext, useMemo, type ReactNode } from "react"

import { darkUi, lightUi, type UiColors } from "./tokens"

type UiValue = {
  colors: UiColors
  mode: "light" | "dark"
  fontsLoaded: boolean
  /** The ops app's tighter scale: 44 and 36 buttons, 32 chips, smaller titles. */
  compact: boolean
}

const UiContext = createContext<UiValue>({ colors: lightUi, mode: "light", fontsLoaded: false, compact: false })

/**
 * Sits inside each app's ThemeProvider. Fonts load from the bundle, so they ship over the air; until
 * they're ready, or if they fail, text uses the system font rather than holding up the app.
 */
export function UiProvider({
  mode,
  compact = false,
  children,
}: {
  mode: "light" | "dark"
  compact?: boolean
  children: ReactNode
}) {
  const [fontsLoaded] = useFonts({
    InstrumentSans_400Regular,
    InstrumentSans_500Medium,
    InstrumentSans_600SemiBold,
    InstrumentSans_700Bold,
    SchibstedGrotesk_700Bold,
    SchibstedGrotesk_800ExtraBold,
  })
  const value = useMemo(
    () => ({ colors: mode === "dark" ? darkUi : lightUi, mode, fontsLoaded, compact }),
    [mode, fontsLoaded, compact],
  )
  return <UiContext.Provider value={value}>{children}</UiContext.Provider>
}

export function useUi(): UiColors {
  return useContext(UiContext).colors
}

export function useUiContext(): UiValue {
  return useContext(UiContext)
}
