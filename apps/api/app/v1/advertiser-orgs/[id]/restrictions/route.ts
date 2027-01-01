import { NextResponse } from "next/server"

import { restrictionCreateSchema } from "@workspace/ops-contracts"

import { controlled, suspendOrg } from "@/lib/access/account-controls"
import { jsonError, parseId, parseJsonBody, requireOpsAdminAccess } from "@/lib/api-utils"

type Params = { params: Promise<{ id: string }> }

/** Suspend an organization. What is already paid keeps running; nothing new starts. */
export async function POST(req: Request, { params }: Params) {
  const auth = await requireOpsAdminAccess()
  if (auth.error) return auth.error
  const orgId = parseId((await params).id)
  if (orgId == null) return jsonError("Invalid organization id", 400)
  const parsed = await parseJsonBody(req, restrictionCreateSchema("org"))
  if ("error" in parsed) return parsed.error
  return controlled(async () => NextResponse.json(await suspendOrg(orgId, parsed.data, auth.access), { status: 201 }))
}
