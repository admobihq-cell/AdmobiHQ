import { NextResponse } from "next/server"

import { forgetRestrictions } from "@/lib/access/restrictions"
import { auditFromCustomerUser } from "@/lib/audit"
import { countOrgOwners, destroyUnusedMedia, getOrgDeletionBlockers, orgDeletionBlockedMessage, resolveCustomerIdentities, retireOrgRows } from "@/lib/advertiser/advertiser-org"
import { jsonError, requireCustomerPermissionAccess } from "@/lib/api-utils"
import { invalidateAdvertiserAccessCache } from "@/lib/customer/customer-auth"
import { defaultOrgName } from "@/lib/customer/customer-clerk"
import { lockOrg } from "@/lib/payments/funding"
import { notifyOrgDeleted } from "@/lib/privacy/notify"
import { requireRecentVerification } from "@/lib/privacy/recent-verification"
import { prisma } from "@/lib/prisma"

/**
 * Deletes it. Their next request would make them a new, unrestricted organization, so a suspended one could be
 * swapped for a fresh one in a minute. That one is made here instead, in the same transaction and with the same
 * suspension. Ops can lift it like any other, and as it is empty it goes with their account if they delete that.
 */
async function deleteOrg(orgId: number, userId: string): Promise<void> {
  const name = await defaultOrgName(userId)
  const unusedMedia = await prisma.$transaction(
    async (tx) => {
      await lockOrg(tx, orgId)
      const from = await tx.accountRestriction.findFirst({
        where: { subject_type: "org", subject_id: String(orgId), kind: "suspend", lifted_at: null, OR: [{ ends_at: null }, { ends_at: { gt: new Date() } }] },
      })
      const unused = await retireOrgRows(tx, orgId)
      if (!from) return unused
      const org = await tx.advertiserOrg.create({ data: { name, members: { create: { clerk_user_id: userId, is_owner: true } } }, select: { id: true } })
      const carried = await tx.accountRestriction.create({
        data: {
          subject_type: "org",
          subject_id: String(org.id),
          kind: from.kind,
          reason: `Carried over from organization #${orgId}, which its owner deleted while it was suspended. ${from.reason}`,
          public_message: from.public_message,
          ends_at: from.ends_at,
          created_by_clerk_id: from.created_by_clerk_id,
          created_by_email: from.created_by_email,
        },
      })
      await tx.auditEvent.create({
        data: {
          app: "api",
          actor_type: "customer",
          actor_user_id: userId,
          org_id: org.id,
          action: "create",
          entity_type: "account_restriction",
          entity_id: String(carried.id),
          summary: `Suspension of organization #${orgId} carried over to organization #${org.id}: its owner deleted it while suspended`,
        },
      })
      return unused
    },
    { maxWait: 10_000, timeout: 20_000 },
  )
  forgetRestrictions()
  await destroyUnusedMedia(unusedMedia)
}

/**
 * Deletes the advertiser org: retireOrgRows keeps it as a tombstone so history
 * reads "<name> (former advertiser)" in ops, and removes members, invites,
 * custom roles and the billing details. Every active member is emailed.
 * Sole-owner path when transfer is not desired.
 */
export async function POST() {
  const auth = await requireCustomerPermissionAccess("org:manage", { allow: "restricted" })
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

  // Read now: deleting removes the member rows.
  const [org, memberIds] = await Promise.all([
    prisma.advertiserOrg.findUnique({ where: { id: auth.access.orgId }, select: { name: true } }),
    prisma.advertiserMember.findMany({
      where: { org_id: auth.access.orgId },
      select: { clerk_user_id: true, removed_at: true },
    }),
  ])

  await deleteOrg(auth.access.orgId, auth.access.userId)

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
