import { NextResponse } from "next/server"

import { memberRestoreSchema } from "@workspace/ops-contracts"

import { controlled } from "@/lib/access/account-controls"
import { restoreMember } from "@/lib/access/org-controls"
import { jsonError, parseId, parseJsonBody, requireOpsAdminAccess } from "@/lib/api-utils"

type Params = { params: Promise<{ id: string; memberId: string }> }

/** Put a removed member back, with a chosen role. Never as an owner. */
export async function POST(req: Request, { params }: Params) {
  const auth = await requireOpsAdminAccess()
  if (auth.error) return auth.error
  const { id, memberId } = await params
  const orgId = parseId(id)
  const memberIdNumber = parseId(memberId)
  if (orgId == null || memberIdNumber == null) return jsonError("Invalid id", 400)
  const parsed = await parseJsonBody(req, memberRestoreSchema)
  if ("error" in parsed) return parsed.error
  return controlled(async () => {
    await restoreMember(orgId, memberIdNumber, parsed.data, auth.access)
    return NextResponse.json({ success: true })
  })
}
