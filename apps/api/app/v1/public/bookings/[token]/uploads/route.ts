import { NextResponse } from "next/server"

import { mediaUploadTicketRequestSchema } from "@workspace/ops-contracts"

import { jsonError, parseJsonBody } from "@/lib/api-utils"
import { linkCanEdit } from "@/lib/bookings/booking-store"
import { openBooking } from "@/lib/bookings/public-booking"
import { MAX_CREATIVES_PER_CAMPAIGN } from "@/lib/campaigns/campaign-creative-storage"
import { createUploadTicket } from "@/lib/campaigns/media-asset-store"

type Params = { params: Promise<{ token: string }> }

/** A signed upload for one artwork file from the booking page. */
export async function POST(req: Request, { params }: Params) {
  const opened = await openBooking(req, params, { bucket: "booking-upload", limit: 30, windowSeconds: 3600 })
  if (opened.error) return opened.error
  const { booking } = opened
  if (!linkCanEdit(booking)) return jsonError("Artwork can't change now. Contact us if something is wrong.", 409)
  if (booking.creatives.length >= MAX_CREATIVES_PER_CAMPAIGN) {
    return jsonError(`A campaign can hold at most ${MAX_CREATIVES_PER_CAMPAIGN} files`, 400)
  }
  const parsed = await parseJsonBody(req, mediaUploadTicketRequestSchema)
  if ("error" in parsed) return parsed.error

  const result = createUploadTicket(booking.org_id, parsed.data)
  if (result.error) return result.error
  return NextResponse.json(result.ticket, { status: 201 })
}
