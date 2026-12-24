import { DISPLAY } from "./tokens"

const BODY = {
  400: "InstrumentSans_400Regular",
  500: "InstrumentSans_500Medium",
  600: "InstrumentSans_600SemiBold",
  700: "InstrumentSans_700Bold",
} as const

const HEADING = { 700: "SchibstedGrotesk_700Bold", 800: "SchibstedGrotesk_800ExtraBold" } as const

export type FontFace = { display: boolean; weight: number }

/**
 * Android picks a font by family name alone and fakes the weight, so each weight is its own family.
 * Weights we don't ship round to the nearest one we do.
 */
export function familyFor({ display, weight }: FontFace): string {
  if (display) return weight >= 800 ? HEADING[800] : HEADING[700]
  return weight >= 700 ? BODY[700] : weight >= 600 ? BODY[600] : weight >= 500 ? BODY[500] : BODY[400]
}

function weightOf(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined
  if (value === "bold") return 700
  if (value === "normal") return 400
  const n = Number(value)
  return Number.isFinite(n) ? n : undefined
}

/**
 * The face a piece of text uses, taking what it doesn't set from the text around it.
 * Null for any other explicit family (icon fonts, monospace), which is left alone.
 */
export function faceOf(
  style: { fontFamily?: string; fontWeight?: unknown },
  parent: FontFace | null,
): FontFace | null {
  if (style.fontFamily && style.fontFamily !== DISPLAY) return null
  return {
    display: style.fontFamily === DISPLAY || (parent?.display ?? false),
    weight: weightOf(style.fontWeight) ?? parent?.weight ?? 400,
  }
}
