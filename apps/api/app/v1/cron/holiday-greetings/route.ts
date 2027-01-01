import { runHolidayGreetings } from "@/lib/holidays/send-greetings"
import { jobRoute } from "@/lib/jobs"

export const maxDuration = 300
export const dynamic = "force-dynamic"

/** Daily at 08:00 Nairobi: today's holiday greetings, and reminders to confirm dates. */
export async function GET(req: Request) {
  return jobRoute("holiday_greetings", req, () => runHolidayGreetings())
}

export async function POST(req: Request) {
  return jobRoute("holiday_greetings", req, () => runHolidayGreetings())
}
