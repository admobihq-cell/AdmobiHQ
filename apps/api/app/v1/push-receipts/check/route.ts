import { jobRoute } from "@/lib/jobs"
import { checkPendingPushReceipts } from "@/lib/push/receipts"

export const maxDuration = 60
export const dynamic = "force-dynamic"

/** Daily at 06:00 Nairobi: which phone notifications arrived. */
export async function GET(req: Request) {
  return jobRoute("push_receipts", req, () => checkPendingPushReceipts())
}

export async function POST(req: Request) {
  return jobRoute("push_receipts", req, () => checkPendingPushReceipts())
}
