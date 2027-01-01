import { jobRoute } from "@/lib/jobs"
import { runReportsDaily } from "@/lib/reports/report-emails"

export const maxDuration = 300
export const dynamic = "force-dynamic"

/** Daily at 09:30 Nairobi: monthly and end-of-campaign reports, after the night's finance job. */
export async function GET(req: Request) {
  return jobRoute("reports_daily", req, () => runReportsDaily())
}

export async function POST(req: Request) {
  return jobRoute("reports_daily", req, () => runReportsDaily())
}
