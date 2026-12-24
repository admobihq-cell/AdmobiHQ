import { DISPLAY } from "@workspace/mobile-ui"

export const spacing = {
  xs: 4,
  sm: 8,
  md: 14,
  lg: 20,
  xl: 32,
} as const

export const radius = {
  sm: 6,
  md: 8,
  lg: 12,
  xl: 14,
  full: 999,
} as const

/** Schibsted Grotesk for titles, Instrument Sans (the default) for everything else. */
export const typography = {
  largeTitle: { fontSize: 32, fontWeight: "800" as const, letterSpacing: -0.6, fontFamily: DISPLAY },
  title: { fontSize: 26, fontWeight: "800" as const, letterSpacing: -0.5, fontFamily: DISPLAY },
  headline: { fontSize: 17, fontWeight: "700" as const, fontFamily: DISPLAY },
  section: { fontSize: 15, fontWeight: "600" as const },
  body: { fontSize: 15, lineHeight: 22 },
  bodySm: { fontSize: 14, lineHeight: 20 },
  caption: { fontSize: 13, lineHeight: 18 },
  label: { fontSize: 14, fontWeight: "600" as const },
  eyebrow: { fontSize: 13, fontWeight: "600" as const },
  display: { fontSize: 30, fontWeight: "800" as const, letterSpacing: -0.6, fontFamily: DISPLAY },
} as const
