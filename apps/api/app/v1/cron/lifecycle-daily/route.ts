import { jobRoute } from "@/lib/jobs"
import { runLifecycleDaily } from "@/lib/campaigns/lifecycle-messages"

export const maxDuration = 300
export const dynamic = "force-dynamic"

/** Daily at 08:30 Nairobi: campaign messages, feedback requests and win-back. */
export async function GET(req: Request) {
  return jobRoute("lifecycle_daily", req, () => runLifecycleDaily())
}

export async function POST(req: Request) {
  return jobRoute("lifecycle_daily", req, () => runLifecycleDaily())
}
