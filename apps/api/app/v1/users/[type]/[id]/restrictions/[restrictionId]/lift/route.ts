import { NextResponse } from "next/server"

import { restrictionLiftSchema, restrictionPermission, SUBJECT_OF_USER_TYPE, type RestrictionKind } from "@workspace/ops-contracts"

import { controlled, findRestriction, isUserType, liftRestriction } from "@/lib/access/account-controls"
import { jsonError, parseId, parseJsonBody, requireOpsAccess, requireOpsAdminAccess, requireOpsPermissionAccess } from "@/lib/api-utils"

type Params = { params: Promise<{ type: string; id: string; restrictionId: string }> }

/** Lifting needs what placing it needed: admins, or `payouts` for a payout hold. */
export async function POST(req: Request, { params }: Params) {
  const ops = await requireOpsAccess()
  if (ops.error) return ops.error
  const { type, id, restrictionId } = await params
  if (!isUserType(type)) return jsonError("Person not found", 404)
  const parsed = await parseJsonBody(req, restrictionLiftSchema)
  if ("error" in parsed) return parsed.error
  return controlled(async () => {
    const row = await findRestriction(SUBJECT_OF_USER_TYPE[type], id, parseId(restrictionId))
    const needed = restrictionPermission(row.kind as RestrictionKind)
    const auth = needed === "admin" ? await requireOpsAdminAccess() : await requireOpsPermissionAccess(needed)
    if (auth.error) return auth.error
    return NextResponse.json(await liftRestriction(row, parsed.data, auth.access))
  })
}
