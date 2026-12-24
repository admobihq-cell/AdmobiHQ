import { darkUi, lightUi, type UiColors } from "@workspace/mobile-ui"

export type ThemeColors = {
  background: string
  foreground: string
  card: string
  cardForeground: string
  primary: string
  primaryForeground: string
  secondary: string
  secondaryForeground: string
  muted: string
  mutedForeground: string
  accent: string
  accentForeground: string
  destructive: string
  destructiveMuted: string
  border: string
  input: string
  ring: string
  success: string
  bg: string
  surface: string
  text: string
  mutedSurface: string
  mutedText: string
  accentSurface: string
  danger: string
}

/** Every role comes from the approved mobile design tokens, so older screens match the new ones. */
function fromUi(ui: UiColors): ThemeColors {
  return {
    background: ui.ground,
    foreground: ui.text,
    card: ui.card,
    cardForeground: ui.text,
    primary: ui.ink,
    primaryForeground: ui.onInk,
    secondary: ui.fill,
    secondaryForeground: ui.text,
    muted: ui.fill,
    mutedForeground: ui.muted,
    accent: ui.moneySoft,
    accentForeground: ui.onMoneySoft,
    destructive: ui.bad,
    destructiveMuted: ui.badSoft,
    border: ui.border,
    input: ui.border,
    ring: ui.ink,
    success: ui.good,
    bg: ui.ground,
    surface: ui.card,
    text: ui.text,
    mutedSurface: ui.fill,
    mutedText: ui.muted,
    accentSurface: ui.moneySoft,
    danger: ui.bad,
  }
}

export const lightColors = fromUi(lightUi)
export const darkColors = fromUi(darkUi)

export type ThemeColorKey = keyof ThemeColors
export type ResolvedTheme = "light" | "dark"
export type ThemeOption = ResolvedTheme | "system"

export const THEME_STORAGE_KEY = "theme"

export function getColorsForTheme(resolved: ResolvedTheme): ThemeColors {
  return resolved === "dark" ? darkColors : lightColors
}
