import { NextResponse } from "next/server"

import { controlled } from "@/lib/access/account-controls"
import { resendInvitation } from "@/lib/access/org-controls"
import { jsonError, parseId, requireOpsAdminAccess } from "@/lib/api-utils"

type Params = { params: Promise<{ id: string; invitationId: string }> }

/** Send a waiting invitation again, with a new link. */
export async function POST(_req: Request, { params }: Params) {
  const auth = await requireOpsAdminAccess()
  if (auth.error) return auth.error
  const { id, invitationId } = await params
  const orgId = parseId(id)
  const invitationIdNumber = parseId(invitationId)
  if (orgId == null || invitationIdNumber == null) return jsonError("Invalid id", 400)
  return controlled(async () => {
    await resendInvitation(orgId, invitationIdNumber, auth.access)
    return NextResponse.json({ success: true })
  })
}
