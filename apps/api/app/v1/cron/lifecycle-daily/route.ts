import { jobRoute } from "@/lib/jobs"

export const maxDuration = 300
export const dynamic = "force-dynamic"

/** Daily at 08:30 Nairobi: campaign messages, feedback requests and win-back. Does nothing yet. */
export async function GET(req: Request) {
  return jobRoute("lifecycle_daily", req, async () => ({}))
}

export async function POST(req: Request) {
  return jobRoute("lifecycle_daily", req, async () => ({}))
}
