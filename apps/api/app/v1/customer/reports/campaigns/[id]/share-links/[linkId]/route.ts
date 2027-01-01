import { NextResponse } from "next/server"

import { auditFromCustomerUser } from "@/lib/audit"
import { jsonError, parseId, requireCustomerPermissionAccess } from "@/lib/api-utils"
import { revokeShareLink } from "@/lib/reports/share-links"

type Params = { params: Promise<{ id: string; linkId: string }> }

/** Cancels a link for good. Works with the flag off too, so a link can always be stopped. */
export async function DELETE(_req: Request, { params }: Params) {
  const auth = await requireCustomerPermissionAccess("campaigns:write", { allow: "suspended_org" })
  if (auth.error) return auth.error
  const { orgId, userId } = auth.access
  const raw = await params
  const [id, linkId] = [parseId(raw.id), parseId(raw.linkId)]
  if (!id || !linkId || !(await revokeShareLink(orgId, id, linkId))) return jsonError("Not found", 404)
  await auditFromCustomerUser(userId, { action: "update", entity_type: "campaign", entity_id: id, summary: `Cancelled a report link for campaign #${id}` })
  return NextResponse.json({ ok: true })
}
