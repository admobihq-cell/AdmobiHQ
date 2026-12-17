import { NextResponse } from "next/server"

import { jsonError, timingSafeEqual } from "@/lib/api-utils"
import { getOpsUser } from "@/lib/auth"
import { runPrivacyRetention } from "@/lib/privacy/purge"

export const maxDuration = 300
export const dynamic = "force-dynamic"

/** Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. */
function hasCronSecret(req: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret) return false
  return timingSafeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`)
}

/**
 * Weekly: deletes what the privacy policy says expires (see RETENTION in
 * @workspace/ops-contracts). Report-only until PRIVACY_RETENTION_ENFORCE=true —
 * deletion is irreversible, so the first runs in production only log counts.
 */
async function handle(req: Request) {
  if (!hasCronSecret(req) && !(await getOpsUser())) {
    return jsonError("Unauthorized", 401)
  }

  try {
    const report = await runPrivacyRetention({ enforce: process.env.PRIVACY_RETENTION_ENFORCE === "true" })
    console.info("[cron/privacy-retention]", JSON.stringify(report))
    return NextResponse.json(report)
  } catch (error) {
    console.error("[cron/privacy-retention]", error)
    return jsonError("Privacy retention cron failed", 500)
  }
}

export const GET = handle
export const POST = handle
