import { NextResponse } from "next/server"

import { restrictionCreateSchema, restrictionPermission, SUBJECT_OF_USER_TYPE } from "@workspace/ops-contracts"

import { controlled, isUserType, restrictPerson, standingRestrictions } from "@/lib/access/account-controls"
import { jsonError, parseJsonBody, requireOpsAccess, requireOpsAdminAccess, requireOpsPermissionAccess } from "@/lib/api-utils"

type Params = { params: Promise<{ type: string; id: string }> }

/** What is in force. The person's page is a 404 once they deleted their account, and a ban still stands then. */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireOpsAdminAccess()
  if (auth.error) return auth.error
  const { type, id } = await params
  if (!isUserType(type)) return jsonError("Person not found", 404)
  return NextResponse.json(await standingRestrictions(SUBJECT_OF_USER_TYPE[type], id))
}

/** Ban or suspend (admins), or hold a driver's payouts (`payouts`). `signedOut: false` means blocked, but still signed in. */
export async function POST(req: Request, { params }: Params) {
  const ops = await requireOpsAccess()
  if (ops.error) return ops.error
  const { type, id } = await params
  if (!isUserType(type)) return jsonError("Person not found", 404)
  const subject = SUBJECT_OF_USER_TYPE[type] as "customer" | "driver"
  const parsed = await parseJsonBody(req, restrictionCreateSchema(subject))
  if ("error" in parsed) return parsed.error
  const needed = restrictionPermission(parsed.data.kind)
  const auth = needed === "admin" ? await requireOpsAdminAccess() : await requireOpsPermissionAccess(needed)
  if (auth.error) return auth.error
  return controlled(async () => NextResponse.json(await restrictPerson(subject, id, parsed.data, auth.access), { status: 201 }))
}
