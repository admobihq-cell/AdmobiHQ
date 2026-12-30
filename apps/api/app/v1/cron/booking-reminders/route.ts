import { runBookingReminders } from "@/lib/bookings/booking-reminders"
import { jobRoute } from "@/lib/jobs"

export const maxDuration = 300
export const dynamic = "force-dynamic"

/** Daily at 09:00 Nairobi: unpaid bookings near or past their deadline, and paid ones still without artwork. */
export async function GET(req: Request) {
  return jobRoute("booking_reminders", req, () => runBookingReminders())
}

export async function POST(req: Request) {
  return jobRoute("booking_reminders", req, () => runBookingReminders())
}
