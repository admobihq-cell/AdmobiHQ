import type { Tone } from "@workspace/mobile-ui"
import type { BookingStage } from "@workspace/ops-contracts"

export const BOOKING_STAGE_TONE: Record<BookingStage, Tone> = {
  awaiting_payment: "review",
  hold_lapsed: "bad",
  needs_artwork: "review",
  changes_requested: "bad",
  in_review: "neutral",
  approved: "good",
  rejected: "bad",
  cancelled: "neutral",
}
