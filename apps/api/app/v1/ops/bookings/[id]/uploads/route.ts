import { NextResponse } from "next/server"

import { mediaUploadTicketRequestSchema } from "@workspace/ops-contracts"

import { jsonError, parseId, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { loadOpsBooking } from "@/lib/bookings/booking-links"
import { fullBeforeUpload } from "@/lib/campaigns/attach-creative"
import { createUploadTicket } from "@/lib/campaigns/media-asset-store"

type Params = { params: Promise<{ id: string }> }

/** A signed upload for artwork the customer sent to ops. */
export async function POST(req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)
  const booking = await loadOpsBooking(id)
  if (!booking) return jsonError("Not found", 404)
  const full = fullBeforeUpload(booking)
  if (full) return full
  const parsed = await parseJsonBody(req, mediaUploadTicketRequestSchema)
  if ("error" in parsed) return parsed.error

  const result = createUploadTicket(booking.org_id, parsed.data)
  if (result.error) return result.error
  return NextResponse.json(result.ticket, { status: 201 })
}
