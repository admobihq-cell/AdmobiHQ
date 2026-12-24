/**
 * The approved mobile design direction (advertiser, driver and ops canvases, 2026-12-24).
 * Ink on ivory, terracotta only for money. The canvases are light only; the dark values keep the
 * web's dark ground (packages/ui globals.css .dark) and were chosen for the same roles.
 */
export type UiColors = {
  ground: string
  card: string
  text: string
  muted: string
  faint: string
  border: string
  hairline: string
  track: string
  /** Primary buttons, selected chips, the active tab. */
  ink: string
  onInk: string
  /** Secondary buttons and unselected chips. */
  fill: string
  /** The wallet band and nothing else. */
  money: string
  onMoney: string
  onMoneyMuted: string
  moneyText: string
  moneySoft: string
  onMoneySoft: string
  good: string
  goodSoft: string
  onGoodSoft: string
  review: string
  reviewSoft: string
  onReviewSoft: string
  bad: string
  badSoft: string
  onBadSoft: string
  scrim: string
}

export const lightUi: UiColors = {
  ground: "#FAF9F7",
  card: "#FFFFFF",
  text: "#1C1A17",
  muted: "#5F5A53",
  faint: "#8A857D",
  border: "#E7E2DB",
  hairline: "#EFEBE5",
  track: "#E7E2DB",
  ink: "#1C1A17",
  onInk: "#FFFFFF",
  fill: "#EFEBE5",
  money: "#9B4525",
  onMoney: "#FFFFFF",
  onMoneyMuted: "#F6E3D8",
  moneyText: "#9B4525",
  moneySoft: "#F4E6DE",
  onMoneySoft: "#6B2E17",
  good: "#2D7A4F",
  goodSoft: "#E3F1E8",
  onGoodSoft: "#23603E",
  review: "#D9B545",
  reviewSoft: "#F3E7C3",
  onReviewSoft: "#5E4509",
  bad: "#B3402A",
  badSoft: "#F8E3DE",
  onBadSoft: "#7A2A1B",
  scrim: "rgba(28, 26, 23, 0.48)",
}

export const darkUi: UiColors = {
  ground: "#11151F",
  card: "#171B27",
  text: "#F9F5EC",
  muted: "#A7AEC0",
  faint: "#7C8498",
  border: "#2B3140",
  hairline: "#232936",
  track: "#2F3646",
  ink: "#F9F5EC",
  onInk: "#11151F",
  fill: "#252B3A",
  money: "#7E3A20",
  onMoney: "#FFFFFF",
  onMoneyMuted: "#F2D6C6",
  moneyText: "#E39A6C",
  moneySoft: "#35251F",
  onMoneySoft: "#F2CDB8",
  good: "#4DB37C",
  goodSoft: "#17302A",
  onGoodSoft: "#8FD9B0",
  review: "#D9B545",
  reviewSoft: "#35301B",
  onReviewSoft: "#EBCF7A",
  bad: "#E06A52",
  badSoft: "#3A2224",
  onBadSoft: "#F5B9AB",
  scrim: "rgba(0, 0, 0, 0.6)",
}

/** Circles are for people and dots only. */
export const radii = { pill: 6, tile: 8, compact: 10, button: 12, card: 14, sheet: 16 } as const

/** Screen edge, and the gap between cards. */
export const EDGE = 20
export const GAP = 12

/** `fontFamily` marker for Schibsted Grotesk; `Text` turns it into the right weight's file. */
export const DISPLAY = "display"

export const type = {
  hero: { fontFamily: DISPLAY, fontSize: 52, lineHeight: 58, fontWeight: "800", letterSpacing: -1 },
  title: { fontFamily: DISPLAY, fontSize: 32, lineHeight: 38, fontWeight: "800", letterSpacing: -0.6 },
  heading: { fontFamily: DISPLAY, fontSize: 26, lineHeight: 31, fontWeight: "800", letterSpacing: -0.5 },
  section: { fontFamily: DISPLAY, fontSize: 20, lineHeight: 26, fontWeight: "700" },
  card: { fontFamily: DISPLAY, fontSize: 17, lineHeight: 23, fontWeight: "700" },
  amount: { fontFamily: DISPLAY, fontSize: 16, lineHeight: 21, fontWeight: "700" },
  row: { fontSize: 15, lineHeight: 20, fontWeight: "600" },
  body: { fontSize: 15, lineHeight: 22, fontWeight: "400" },
  meta: { fontSize: 13, lineHeight: 18, fontWeight: "400" },
  label: { fontSize: 14, lineHeight: 19, fontWeight: "600" },
  small: { fontSize: 12, lineHeight: 16, fontWeight: "600" },
} as const

export type Tone = "neutral" | "good" | "review" | "bad" | "money"

/** Soft background and its text colour, for pills, tiles and notices. */
export function toneColors(ui: UiColors, tone: Tone): { bg: string; fg: string; solid: string } {
  switch (tone) {
    case "good":
      return { bg: ui.goodSoft, fg: ui.onGoodSoft, solid: ui.good }
    case "review":
      return { bg: ui.reviewSoft, fg: ui.onReviewSoft, solid: ui.review }
    case "bad":
      return { bg: ui.badSoft, fg: ui.onBadSoft, solid: ui.bad }
    case "money":
      return { bg: ui.moneySoft, fg: ui.onMoneySoft, solid: ui.money }
    default:
      return { bg: ui.fill, fg: ui.muted, solid: ui.ink }
  }
}
