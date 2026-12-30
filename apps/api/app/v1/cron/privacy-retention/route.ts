import { jobRoute } from "@/lib/jobs"
import { runPrivacyRetention } from "@/lib/privacy/purge"

export const maxDuration = 300
export const dynamic = "force-dynamic"

async function clean() {
  const report = await runPrivacyRetention({ enforce: process.env.PRIVACY_RETENTION_ENFORCE === "true" })
  console.info("[cron/privacy-retention]", JSON.stringify(report))
  return report
}

/**
 * Weekly: deletes what the privacy policy says expires (see RETENTION in
 * @workspace/ops-contracts). Report-only until PRIVACY_RETENTION_ENFORCE=true —
 * deletion is irreversible, so the first runs in production only log counts.
 */
export async function GET(req: Request) {
  return jobRoute("privacy_retention", req, clean)
}

export async function POST(req: Request) {
  return jobRoute("privacy_retention", req, clean)
}
