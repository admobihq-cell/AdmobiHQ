import { NextResponse } from "next/server"

import { auditFromCustomerUser } from "@/lib/audit"
import { jsonError, parseId, requireCustomerPermissionAccess } from "@/lib/api-utils"
import { prisma } from "@/lib/prisma"

type Params = { params: Promise<{ invitationId: string }> }

export async function DELETE(_req: Request, { params }: Params) {
  const auth = await requireCustomerPermissionAccess("team:manage", { allow: "suspended_org" })
  if (auth.error) return auth.error

  const invitationId = parseId((await params).invitationId)
  if (invitationId == null) return jsonError("Invalid invitation id", 400)

  const invitation = await prisma.advertiserInvitation.findFirst({
    where: { id: invitationId, org_id: auth.access.orgId },
  })
  if (!invitation) return jsonError("Invitation not found", 404)
  if (invitation.accepted_at) return jsonError("Invitation already accepted", 409)
  if (invitation.revoked_at) return jsonError("Invitation already revoked", 409)

  // Conditional: they may be accepting it right now, and then they are a member to remove instead.
  const { count } = await prisma.advertiserInvitation.updateMany({
    where: { id: invitation.id, accepted_at: null, revoked_at: null },
    data: { revoked_at: new Date() },
  })
  if (count === 0) return jsonError("Invitation already accepted or revoked", 409)

  await auditFromCustomerUser(auth.access.userId, {
    action: "delete",
    entity_type: "advertiser_invitation",
    entity_id: invitation.id,
    summary: `Revoked invitation for ${invitation.email}`,
  })

  return NextResponse.json({ success: true })
}
