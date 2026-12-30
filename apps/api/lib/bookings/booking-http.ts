import { NextResponse } from "next/server"

import { jsonError } from "@/lib/api-utils"
import type { OpsAccess } from "@/lib/campaigns/review-campaign"
import { afterBookingPaid } from "@/lib/bookings/booking-notify"
import { loadOpsBooking } from "@/lib/bookings/booking-links"
import { BookingError, toOpsBooking } from "@/lib/bookings/booking-store"
import { announceCampaignSubmitted, type SubmittedCampaign } from "@/lib/campaigns/submit-campaign"
import { liveChannel, publishLive } from "@/lib/realtime"

export function bookingErrorResponse(error: unknown): NextResponse {
  if (error instanceof BookingError) return jsonError(error.message, error.status, error.issues)
  throw error
}

export async function opsBookingResponse(id: number) {
  const booking = await loadOpsBooking(id)
  return booking ? NextResponse.json(await toOpsBooking(booking)) : jsonError("Not found", 404)
}

/** Other ops screens showing this campaign refetch. publishLive never throws. */
export const bookingChanged = (id: number, access?: Pick<OpsAccess, "userId">) =>
  publishLive([liveChannel.ops], { topic: "campaign", id, ...(access ? { actor: access.userId } : {}) })

/** What everyone hears once a booking is paid for or sent to review. `justPaid` is false for one that was already paid. */
export async function announceFunded(
  id: number,
  result: { submitted: SubmittedCampaign | null; awaitingArtwork: boolean },
  justPaid: boolean,
): Promise<void> {
  if (result.submitted) await announceCampaignSubmitted(result.submitted, { userId: null })
  if (justPaid && (result.submitted || result.awaitingArtwork)) await afterBookingPaid(id, { needsArtwork: result.awaitingArtwork })
}
