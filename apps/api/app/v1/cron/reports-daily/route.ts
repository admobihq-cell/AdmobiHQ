import { jobRoute } from "@/lib/jobs"

export const maxDuration = 300
export const dynamic = "force-dynamic"

/** Daily at 09:30 Nairobi: monthly and end-of-campaign reports, after the night's finance job. Does nothing yet. */
export async function GET(req: Request) {
  return jobRoute("reports_daily", req, async () => ({}))
}

export async function POST(req: Request) {
  return jobRoute("reports_daily", req, async () => ({}))
}
