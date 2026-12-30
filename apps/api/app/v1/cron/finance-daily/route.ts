import { jobRoute } from "@/lib/jobs"
import { runFinanceDaily } from "@/lib/payments/finance-daily"

export const maxDuration = 300
export const dynamic = "force-dynamic"

/** Nightly at 00:30 Nairobi: reconcile payments, write spend, release credit, digest. */
export async function GET(req: Request) {
  return jobRoute("finance_daily", req, () => runFinanceDaily())
}

export async function POST(req: Request) {
  return jobRoute("finance_daily", req, () => runFinanceDaily())
}
