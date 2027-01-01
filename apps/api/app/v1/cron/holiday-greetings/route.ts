import { jobRoute } from "@/lib/jobs"

export const maxDuration = 300
export const dynamic = "force-dynamic"

/** Daily at 08:00 Nairobi: today's holiday greeting. Does nothing yet. */
export async function GET(req: Request) {
  return jobRoute("holiday_greetings", req, async () => ({}))
}

export async function POST(req: Request) {
  return jobRoute("holiday_greetings", req, async () => ({}))
}
