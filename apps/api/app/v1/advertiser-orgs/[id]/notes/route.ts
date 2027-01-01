import { NextResponse } from "next/server"

import { accountNoteCreateSchema } from "@workspace/ops-contracts"

import { controlled, noteOnOrg } from "@/lib/access/account-controls"
import { jsonError, parseId, parseJsonBody, requireOpsAdminAccess } from "@/lib/api-utils"

type Params = { params: Promise<{ id: string }> }

/** A note for staff, or a warning that is also sent to everyone who manages the organization. */
export async function POST(req: Request, { params }: Params) {
  const auth = await requireOpsAdminAccess()
  if (auth.error) return auth.error
  const orgId = parseId((await params).id)
  if (orgId == null) return jsonError("Invalid organization id", 400)
  const parsed = await parseJsonBody(req, accountNoteCreateSchema)
  if ("error" in parsed) return parsed.error
  return controlled(async () => NextResponse.json(await noteOnOrg(orgId, parsed.data, auth.access), { status: 201 }))
}
