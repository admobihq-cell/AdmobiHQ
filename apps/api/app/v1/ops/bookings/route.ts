import { NextResponse } from "next/server"

import { bookingCreateSchema, type BookingCreatedDto } from "@workspace/ops-contracts"

import { auditFromOpsUser } from "@/lib/audit"
import { parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { bookingChanged, bookingErrorResponse } from "@/lib/bookings/booking-http"
import { BOOKING_INCLUDE } from "@/lib/bookings/booking-links"
import { emailBookingLink } from "@/lib/bookings/booking-notify"
import { createBooking, toOpsBooking } from "@/lib/bookings/booking-store"
import { pausedResponse } from "@/lib/pauses"
import { prisma } from "@/lib/prisma"

/** Bookings ops made that still wait for the customer: to pay, or to send artwork. Soonest deadline first. */
export async function GET() {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const rows = await prisma.campaign.findMany({
    where: { booked_by_ops_id: { not: null }, org_id: { not: null }, status: { in: ["draft", "changes_requested"] } },
    include: BOOKING_INCLUDE,
    orderBy: [{ ops_hold_until: "asc" }, { id: "desc" }],
    take: 200,
  })
  // One after another: each works out its balance in a transaction, and the pool is small.
  const items = []
  for (const row of rows) items.push(await toOpsBooking(row))
  return NextResponse.json({ items })
}

/** Book a campaign for someone who called or emailed. Needs `campaigns`. */
export async function POST(req: Request) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const parsed = await parseJsonBody(req, bookingCreateSchema)
  if ("error" in parsed) return parsed.error

  const paused = await pausedResponse("bookings")
  if (paused) return paused

  let booked
  try {
    booked = await createBooking(auth.access, parsed.data)
  } catch (error) {
    return bookingErrorResponse(error)
  }
  const { campaign, company, url } = booked
  await auditFromOpsUser(auth.access, {
    action: "create",
    entity_type: "campaign",
    entity_id: campaign.id,
    org_id: campaign.org_id,
    summary: `Campaign #${campaign.id} "${campaign.name}" booked for ${company}`,
  })
  await bookingChanged(campaign.id, auth.access)
  const emailed = parsed.data.sendLink ? await emailBookingLink(campaign, company, url) : false
  const body: BookingCreatedDto = { id: campaign.id, url, emailed }
  return NextResponse.json(body, { status: 201 })
}
