import type { Daypart } from "./analytics"
import type { CampaignMarket } from "./enums"

/*
 * How busy Nairobi typically is, to help someone pick areas and times. These are our own rough
 * patterns, not measurements: always show FOOTFALL_NOTE beside them, and never feed them into a
 * price, a number of plays, availability or a report.
 */

export const FOOTFALL_NOTE = "Typical pattern, not measured"

export const FOOTFALL_LEVELS = ["Quiet", "Steady", "Busy", "Peak"] as const

/** 0 (Quiet) to 3 (Peak), on a typical weekday. */
export const FOOTFALL_BY_AREA: Record<CampaignMarket, Record<Daypart, 0 | 1 | 2 | 3>> = {
  CBD: { morning: 3, midday: 3, evening: 3, night: 1 },
  Westlands: { morning: 2, midday: 2, evening: 3, night: 2 },
  Kilimani: { morning: 2, midday: 1, evening: 2, night: 2 },
  Karen: { morning: 1, midday: 2, evening: 1, night: 0 },
  "Mombasa Rd": { morning: 3, midday: 1, evening: 3, night: 1 },
  Eastlands: { morning: 3, midday: 2, evening: 3, night: 1 },
}

/** Out of 100, one value an hour starting at 6 am, so every time of day is one unbroken stretch. */
export const FOOTFALL_RHYTHM = [
  { key: "commuters", label: "Commuters", hours: [70, 95, 100, 72, 48, 38, 40, 44, 42, 48, 68, 92, 98, 80, 54, 34, 22, 12, 6, 4, 3, 5, 14, 40] },
  { key: "shoppers", label: "Shoppers", hours: [6, 10, 18, 34, 52, 66, 78, 82, 76, 74, 80, 88, 84, 66, 42, 20, 8, 4, 2, 2, 2, 2, 3, 4] },
  { key: "nightlife", label: "Nightlife", hours: [6, 4, 4, 4, 6, 8, 12, 14, 14, 16, 22, 32, 46, 60, 74, 84, 90, 88, 76, 60, 40, 24, 14, 8] },
] as const
