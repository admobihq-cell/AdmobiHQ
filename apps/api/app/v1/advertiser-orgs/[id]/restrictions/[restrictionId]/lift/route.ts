import { NextResponse } from "next/server"

import { restrictionLiftSchema } from "@workspace/ops-contracts"

import { controlled, findRestriction, liftRestriction } from "@/lib/access/account-controls"
import { jsonError, parseId, parseJsonBody, requireOpsAdminAccess } from "@/lib/api-utils"

type Params = { params: Promise<{ id: string; restrictionId: string }> }

/** Lift an organization's suspension. */
export async function POST(req: Request, { params }: Params) {
  const auth = await requireOpsAdminAccess()
  if (auth.error) return auth.error
  const { id, restrictionId } = await params
  const orgId = parseId(id)
  const restrictionIdNumber = parseId(restrictionId)
  if (orgId == null || restrictionIdNumber == null) return jsonError("Invalid id", 400)
  const parsed = await parseJsonBody(req, restrictionLiftSchema)
  if ("error" in parsed) return parsed.error
  return controlled(async () => NextResponse.json(await liftRestriction(await findRestriction("org", String(orgId), restrictionIdNumber), parsed.data, auth.access)))
}
