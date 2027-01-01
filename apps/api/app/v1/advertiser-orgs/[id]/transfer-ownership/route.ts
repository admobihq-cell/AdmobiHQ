import { NextResponse } from "next/server"

import { opsOwnershipTransferSchema } from "@workspace/ops-contracts"

import { controlled } from "@/lib/access/account-controls"
import { transferOwnership } from "@/lib/access/org-controls"
import { jsonError, parseId, parseJsonBody, requireOpsAdminAccess } from "@/lib/api-utils"

type Params = { params: Promise<{ id: string }> }

/** Make a member the owner, for when the owner is banned or gone. */
export async function POST(req: Request, { params }: Params) {
  const auth = await requireOpsAdminAccess()
  if (auth.error) return auth.error
  const orgId = parseId((await params).id)
  if (orgId == null) return jsonError("Invalid organization id", 400)
  const parsed = await parseJsonBody(req, opsOwnershipTransferSchema)
  if ("error" in parsed) return parsed.error
  return controlled(async () => {
    await transferOwnership(orgId, parsed.data, auth.access)
    return NextResponse.json({ success: true })
  })
}
