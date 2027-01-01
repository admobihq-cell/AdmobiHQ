import { NextResponse } from "next/server"

import { countOrgOwners, getOrgDeletionBlockers, isEmptySoloOrg, keepingAnOwner, retireOrg } from "@/lib/advertiser/advertiser-org"
import { recordAuditEvent } from "@/lib/audit"
import { jsonError, requireCustomerIdentityAccess } from "@/lib/api-utils"
import { invalidateAdvertiserAccessCache } from "@/lib/customer/customer-auth"
import { customerClerkClient } from "@/lib/customer/customer-clerk"
import { notifyPrivacyActivity } from "@/lib/privacy/notify"
import { erasePersonRows } from "@/lib/privacy/person-rows"
import { requireRecentVerification } from "@/lib/privacy/recent-verification"
import { prisma } from "@/lib/prisma"
import { checkRateLimit } from "@/lib/rate-limit"

/**
 * DELETE /v1/customer/privacy/account — the advertiser deletes their own
 * account (DPA 2019 s.40 right to erasure).
 *
 * Replaces the client-side `user.delete()`, which only removed the Clerk user:
 * the sole-owner guard lived in the UI alone and our own rows stayed behind.
 * Here the guard is enforced server-side, the person's own rows go, and the
 * Clerk user is deleted last so a failure part-way leaves them able to retry.
 *
 * Org records (campaigns, billing, support threads about the org) stay with the
 * organization — they belong to the business, and billing is kept 5 years by law.
 *
 * Identity-only auth: a member who was already removed from their org must
 * still be able to delete their account.
 */
export async function DELETE(req: Request) {
  const auth = await requireCustomerIdentityAccess({ allow: "restricted" })
  if (auth.error) return auth.error
  const { userId } = auth.access

  // A live session isn't enough for this: Clerk asks the user to confirm it's them first.
  const unverified = await requireRecentVerification("customer")
  if (unverified) return unverified

  const limited = await checkRateLimit(req, "privacy-delete", { limit: 3, windowSeconds: 600, identifier: userId })
  if (limited) return limited

  const member = await prisma.advertiserMember.findUnique({ where: { clerk_user_id: userId } })
  const soleOwner = member && !member.removed_at && member.is_owner && (await countOrgOwners(member.org_id, member.id)) < 1
  if (soleOwner) {
    const removable = (await isEmptySoloOrg(member.org_id)) && !(await getOrgDeletionBlockers(member.org_id)).blocked
    if (!removable) {
      return jsonError(
        "You're the only owner of this organization. Transfer ownership or delete the organization first.",
        409,
      )
    }
  }

  // A sole owner's member row goes with the org, below.
  if (member && !member.removed_at && !soleOwner) {
    const left = await keepingAnOwner(
      member.org_id,
      member.id,
      (tx) => tx.advertiserMember.update({ where: { id: member.id }, data: { removed_at: new Date(), is_owner: false } }),
      { evenIfBanned: true },
    )
    if (!left) return jsonError("You just became the only owner of this organization. Refresh and try again.", 409)
  }

  await prisma.$transaction([
    prisma.customerPushToken.deleteMany({ where: { clerk_user_id: userId } }),
    prisma.customerNotification.deleteMany({ where: { clerk_user_id: userId } }),
    prisma.announcementDelivery.deleteMany({ where: { clerk_user_id: userId } }),
    prisma.mediaAssetStar.deleteMany({ where: { clerk_user_id: userId } }),
    prisma.advertiserAdminRequest.deleteMany({ where: { clerk_user_id: userId } }),
    ...erasePersonRows("customer", userId),
    // The support side-table's link to this login. Cases stay with the org.
    prisma.customer.updateMany({ where: { clerk_user_id: userId }, data: { clerk_user_id: null, name: null, phone: null } }),
  ])
  // Last, because it removes the member row: until then a failed attempt can simply be repeated.
  if (soleOwner) await retireOrg(member.org_id)
  invalidateAdvertiserAccessCache(userId)

  if (member && !member.removed_at && !soleOwner) {
    // Without the email, which was just cleared from their other lines.
    await recordAuditEvent({
      app: "api",
      actor_type: "customer",
      actor_user_id: userId,
      action: "delete",
      entity_type: "advertiser_member",
      entity_id: member.id,
      summary: "Deleted their account",
    })
  }

  // Read before the Clerk user goes, for the confirmation email.
  const user = await customerClerkClient.users.getUser(userId).catch(() => null)
  try {
    await customerClerkClient.users.deleteUser(userId)
  } catch (error) {
    console.error("[customer /v1/customer/privacy/account DELETE] Clerk delete failed:", error)
    return jsonError("Your data was removed but the sign-in account couldn't be deleted. Please try again.", 502)
  }

  await notifyPrivacyActivity({ kind: "deletion", email: user?.primaryEmailAddress?.emailAddress, name: user?.firstName })
  return NextResponse.json({ success: true })
}
