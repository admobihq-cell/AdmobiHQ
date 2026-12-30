import { NextResponse } from "next/server"

import { openBooking } from "@/lib/bookings/public-booking"
import { toPublicBooking } from "@/lib/bookings/booking-store"

type Params = { params: Promise<{ token: string }> }

/** What the booking page shows. The link is the credential; there is no account. */
export async function GET(req: Request, { params }: Params) {
  const opened = await openBooking(req, params)
  if (opened.error) return opened.error
  return NextResponse.json(await toPublicBooking(opened.booking), { headers: { "Cache-Control": "no-store" } })
}
