import { NextResponse } from "next/server"

import { auditFromCustomerUser } from "@/lib/audit"
import { countOrgOwners, getOrgDeletionBlockers, orgDeletionBlockedMessage, resolveCustomerIdentities, retireOrg } from "@/lib/advertiser/advertiser-org"
import { jsonError, requireCustomerPermissionAccess } from "@/lib/api-utils"
import { invalidateAdvertiserAccessCache } from "@/lib/customer/customer-auth"
import { notifyOrgDeleted } from "@/lib/privacy/notify"
import { requireRecentVerification } from "@/lib/privacy/recent-verification"
import { prisma } from "@/lib/prisma"

/**
 * Deletes the advertiser org: retireOrg keeps it as a tombstone so history
 * reads "<name> (former advertiser)" in ops, and removes members, invites,
 * custom roles and the billing details. Every active member is emailed.
 * Sole-owner path when transfer is not desired.
 */
export async function POST() {
  const auth = await requireCustomerPermissionAccess("org:manage")
  if (auth.error) return auth.error
  if (!auth.access.isOwner) return jsonError("Only the owner can delete the organization", 403)

  const owners = await countOrgOwners(auth.access.orgId)
  if (owners !== 1) {
    return jsonError("Resolve the extra owners first", 409)
  }

  const blockers = await getOrgDeletionBlockers(auth.access.orgId)
  const blockedMessage = orgDeletionBlockedMessage(blockers)
  if (blockedMessage) return NextResponse.json({ error: blockedMessage, reason: "deletion_blocked", ...blockers }, { status: 409 })

  // Same step-up as account deletion: Clerk asks the owner to confirm it's them.
  const unverified = await requireRecentVerification("customer")
  if (unverified) return unverified

  // Read now: retireOrg removes the member rows.
  const [org, memberIds] = await Promise.all([
    prisma.advertiserOrg.findUnique({ where: { id: auth.access.orgId }, select: { name: true } }),
    prisma.advertiserMember.findMany({
      where: { org_id: auth.access.orgId },
      select: { clerk_user_id: true, removed_at: true },
    }),
  ])

  await retireOrg(auth.access.orgId)

  for (const m of memberIds) {
    invalidateAdvertiserAccessCache(m.clerk_user_id)
  }

  // Actor's membership is gone — stamp audit without org (best-effort).
  try {
    await auditFromCustomerUser(auth.access.userId, {
      action: "delete",
      entity_type: "advertiser_org",
      entity_id: auth.access.orgId,
      summary: `Deleted organization #${auth.access.orgId}`,
    })
  } catch {
    // membership gone; org_id stamp may be null — still fine
  }

  const identities = await resolveCustomerIdentities(
    memberIds.filter((m) => !m.removed_at).map((m) => m.clerk_user_id),
  )
  const actor = identities.get(auth.access.userId)
  await notifyOrgDeleted({
    orgName: org?.name || "Your organization",
    actorName: actor?.name || actor?.email || "The owner",
    emails: [...identities.values()].flatMap((i) => (i.email ? [i.email] : [])),
  })

  return NextResponse.json({ success: true })
}
