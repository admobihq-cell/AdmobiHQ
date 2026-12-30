import { NextResponse } from "next/server"

import { jsonError, timingSafeEqual } from "@/lib/api-utils"
import { getOpsUser } from "@/lib/auth"
import { runBookingReminders } from "@/lib/bookings/booking-reminders"

export const maxDuration = 300
export const dynamic = "force-dynamic"

/** Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. */
function hasCronSecret(req: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret) return false
  return timingSafeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`)
}

/** Daily at 09:00 Nairobi: unpaid bookings near or past their deadline, and paid ones still without artwork. */
async function handle(req: Request) {
  if (!hasCronSecret(req) && !(await getOpsUser())) {
    return jsonError("Unauthorized", 401)
  }

  try {
    return NextResponse.json(await runBookingReminders())
  } catch (error) {
    console.error("[cron/booking-reminders]", error)
    return jsonError("Booking reminders failed", 500)
  }
}

export async function GET(req: Request) {
  return handle(req)
}

export async function POST(req: Request) {
  return handle(req)
}
