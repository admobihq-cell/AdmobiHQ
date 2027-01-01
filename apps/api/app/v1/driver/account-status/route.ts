import { NextResponse } from "next/server"

import type { AccountStatusDto } from "@workspace/ops-contracts"

import { restrictionFor } from "@/lib/access/restrictions"
import { jsonError, requireDriverAccess } from "@/lib/api-utils"

/** Why the app shows "Your account is restricted", or null. A payout hold isn't one: it blocks nothing in the app. */
export async function GET() {
  const auth = await requireDriverAccess({ allow: "restricted" })
  if (auth.error) return auth.error
  try {
    const restriction = await restrictionFor("driver", auth.access.userId)
    return NextResponse.json({ restriction } satisfies AccountStatusDto, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    console.error("[driver /v1/driver/account-status GET]", error)
    return jsonError("We couldn't check your account just now. Please try again.", 503)
  }
}
