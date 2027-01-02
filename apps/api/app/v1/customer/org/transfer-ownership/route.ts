import { NextResponse } from "next/server"
import { z } from "zod"

import { restrictionNow } from "@/lib/access/restrictions"
import { CANT_OWN } from "@/lib/advertiser/advertiser-org"
import { auditFromCustomerUser } from "@/lib/audit"
import { jsonError, parseJsonBody, requireCustomerPermissionAccess } from "@/lib/api-utils"
import { invalidateAdvertiserAccessCache } from "@/lib/customer/customer-auth"
import { notifyOwnershipTransferred, notifyRoleChanged } from "@/lib/notifications/account-notices"
import { lockOrg } from "@/lib/payments/funding"
import { prisma } from "@/lib/prisma"

const transferSchema = z.object({
  memberId: z.number().int().positive(),
})

/** Promote another active member to owner and demote the caller (owner only). */
export async function POST(req: Request) {
  const auth = await requireCustomerPermissionAccess("org:manage")
  if (auth.error) return auth.error
  if (!auth.access.isOwner) return jsonError("Only the owner can transfer ownership", 403)

  const parsed = await parseJsonBody(req, transferSchema)
  if ("error" in parsed) return parsed.error

  const target = await prisma.advertiserMember.findFirst({
    where: {
      id: parsed.data.memberId,
      org_id: auth.access.orgId,
      removed_at: null,
    },
  })
  if (!target) return jsonError("Member not found", 404)
  if (target.clerk_user_id === auth.access.userId) {
    return jsonError("Pick another member", 400)
  }

  const caller = await prisma.advertiserMember.findUnique({
    where: { clerk_user_id: auth.access.userId },
    include: { role: { select: { name: true } } },
  })
  if (!caller || caller.removed_at) return jsonError("Not a member", 403)

  const memberRole = await prisma.advertiserRole.findFirst({
    where: { org_id: null, name: "Member" },
  })

  const transferred = await prisma.$transaction(async (tx) => {
    // The same lock as keepingAnOwner, so the new owner can't be leaving at this moment.
    await lockOrg(tx, auth.access.orgId)
    if (await restrictionNow("customer", target.clerk_user_id, tx)) return "cant_own" as const
    // Conditional: a second transfer sent at the same time finds the caller no longer the owner.
    const demoted = await tx.advertiserMember.updateMany({
      where: { id: caller.id, org_id: auth.access.orgId, is_owner: true, removed_at: null },
      data: { is_owner: false, role_id: caller.role_id ?? memberRole?.id ?? null },
    })
    if (demoted.count === 0) return "not_owner" as const
    // Conditional too: if they just left, the org would be handed to nobody.
    const promoted = await tx.advertiserMember.updateMany({
      where: { id: target.id, org_id: auth.access.orgId, removed_at: null },
      data: { is_owner: true, role_id: null },
    })
    if (promoted.count === 0) {
      await tx.advertiserMember.update({ where: { id: caller.id }, data: { is_owner: true, role_id: caller.role_id } })
      return "target_left" as const
    }
    return "done" as const
  })
  if (transferred === "not_owner") return jsonError("Only the owner can transfer ownership", 403)
  if (transferred === "cant_own") return jsonError(CANT_OWN, 409)
  if (transferred === "target_left") return jsonError("Member not found", 404)

  invalidateAdvertiserAccessCache(auth.access.userId)
  invalidateAdvertiserAccessCache(target.clerk_user_id)
  const callerRole = caller.role?.name ?? memberRole?.name ?? null
  // With two owners, handing over to the other one only changes the caller.
  if (target.is_owner) notifyRoleChanged(caller, "Owner", callerRole ?? "no role")
  else notifyOwnershipTransferred(caller, callerRole, target)

  await auditFromCustomerUser(auth.access.userId, {
    action: "update",
    entity_type: "advertiser_member",
    entity_id: target.id,
    summary: `Transferred ownership to member #${target.id}`,
  })

  return NextResponse.json({ success: true })
}
