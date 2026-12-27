import { NextResponse } from "next/server"
import { z } from "zod"

import { auditFromCustomerUser } from "@/lib/audit"
import { jsonError, parseJsonBody, requireCustomerPermissionAccess } from "@/lib/api-utils"
import { invalidateAdvertiserAccessCache } from "@/lib/customer/customer-auth"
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
  })
  if (!caller || caller.removed_at) return jsonError("Not a member", 403)

  const memberRole = await prisma.advertiserRole.findFirst({
    where: { org_id: null, name: "Member" },
  })

  const transferred = await prisma.$transaction(async (tx) => {
    // The same lock as keepingAnOwner, so the new owner can't be leaving at this moment.
    await lockOrg(tx, auth.access.orgId)
    // Conditional: if they just left, the org would be handed to nobody.
    const { count } = await tx.advertiserMember.updateMany({
      where: { id: target.id, org_id: auth.access.orgId, removed_at: null },
      data: { is_owner: true, role_id: null },
    })
    if (count === 0) return false
    await tx.advertiserMember.update({
      where: { id: caller.id },
      data: {
        is_owner: false,
        role_id: caller.role_id ?? memberRole?.id ?? null,
      },
    })
    return true
  })
  if (!transferred) return jsonError("Member not found", 404)

  invalidateAdvertiserAccessCache(auth.access.userId)
  invalidateAdvertiserAccessCache(target.clerk_user_id)

  await auditFromCustomerUser(auth.access.userId, {
    action: "update",
    entity_type: "advertiser_member",
    entity_id: target.id,
    summary: `Transferred ownership to member #${target.id}`,
  })

  return NextResponse.json({ success: true })
}
