import { NextResponse } from "next/server"

import type { AccountStatusDto } from "@workspace/ops-contracts"

import { restrictionFor } from "@/lib/access/restrictions"
import { jsonError, requireCustomerIdentityAccess } from "@/lib/api-utils"
import { getAdvertiserOrgId } from "@/lib/customer/customer-auth"

/** Why the app shows "Your account is restricted", or null. The person's own restriction comes before their organization's. */
export async function GET() {
  const auth = await requireCustomerIdentityAccess({ allow: "restricted" })
  if (auth.error) return auth.error
  const { userId } = auth.access
  try {
    let restriction = await restrictionFor("customer", userId)
    if (!restriction) {
      const orgId = await getAdvertiserOrgId(userId)
      if (orgId !== null) restriction = await restrictionFor("org", orgId)
    }
    return NextResponse.json({ restriction } satisfies AccountStatusDto, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    console.error("[customer /v1/customer/account-status GET]", error)
    return jsonError("We couldn't check your account just now. Please try again.", 503)
  }
}
