import { NextResponse } from "next/server"

import { requireDriverAccess } from "@/lib/api-utils"
import { exportHistory } from "@/lib/privacy/export-history"

export const dynamic = "force-dynamic"

/** GET /v1/driver/privacy/exports: when the caller downloaded their personal data, and what was in it. */
export async function GET() {
  const auth = await requireDriverAccess({ allow: "restricted" })
  if (auth.error) return auth.error
  return NextResponse.json(await exportHistory("driver_profile", auth.access.userId), {
    headers: { "Cache-Control": "private, no-store" },
  })
}
