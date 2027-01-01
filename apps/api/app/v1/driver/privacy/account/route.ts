import { NextResponse } from "next/server"

import { recordAuditEvent } from "@/lib/audit"
import { jsonError, requireDriverAccess } from "@/lib/api-utils"
import { driverClerkClient } from "@/lib/driver/driver-clerk"
import { notifyPrivacyActivity } from "@/lib/privacy/notify"
import { deleteDriverPersonalData } from "@/lib/privacy/purge"
import { requireRecentVerification } from "@/lib/privacy/recent-verification"
import { checkRateLimit } from "@/lib/rate-limit"

export const maxDuration = 60

/**
 * DELETE /v1/driver/privacy/account — the driver deletes their own account
 * (DPA 2019 s.40 right to erasure). Documents are destroyed in Cloudinary,
 * personal rows removed, payout tax records kept as a name + KRA PIN stub,
 * and the Clerk user deleted last so a failure part-way can be retried.
 */
export async function DELETE(req: Request) {
  const auth = await requireDriverAccess({ allow: "restricted" })
  if (auth.error) return auth.error
  const { userId } = auth.access

  // A live session isn't enough for this: Clerk asks the user to confirm it's them first.
  const unverified = await requireRecentVerification("driver")
  if (unverified) return unverified

  const limited = await checkRateLimit(req, "privacy-delete", { limit: 3, windowSeconds: 600, identifier: userId })
  if (limited) return limited

  const result = await deleteDriverPersonalData(userId)
  if (!result.ok) {
    return result.reason === "payout_in_flight"
      ? jsonError("A payout to you hasn't arrived yet. Try again once it has, or contact support if it failed.", 409)
      : jsonError("We couldn't delete your documents just now. Nothing else was changed — please try again.", 503)
  }

  await recordAuditEvent({
    app: "api",
    actor_type: "driver_user",
    actor_user_id: userId,
    action: "delete",
    entity_type: "driver_profile",
    entity_id: userId,
    summary: "Driver deleted their account",
  })

  // Read before the Clerk user goes, for the confirmation email.
  const user = await driverClerkClient.users.getUser(userId).catch(() => null)
  try {
    await driverClerkClient.users.deleteUser(userId)
  } catch (error) {
    console.error("[driver /v1/driver/privacy/account DELETE] Clerk delete failed:", error)
    return jsonError("Your data was removed but the sign-in account couldn't be deleted. Please try again.", 502)
  }

  await notifyPrivacyActivity({ kind: "deletion", email: user?.primaryEmailAddress?.emailAddress, name: user?.firstName })
  return NextResponse.json({ success: true })
}
