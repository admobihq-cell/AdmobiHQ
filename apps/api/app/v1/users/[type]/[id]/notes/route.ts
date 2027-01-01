import { NextResponse } from "next/server"

import { accountNoteCreateSchema, SUBJECT_OF_USER_TYPE } from "@workspace/ops-contracts"

import { controlled, isUserType, noteOnPerson } from "@/lib/access/account-controls"
import { jsonError, parseJsonBody, requireOpsAdminAccess } from "@/lib/api-utils"

type Params = { params: Promise<{ type: string; id: string }> }

/** A note for staff, or a warning that is also sent to the person. */
export async function POST(req: Request, { params }: Params) {
  const auth = await requireOpsAdminAccess()
  if (auth.error) return auth.error
  const { type, id } = await params
  if (!isUserType(type)) return jsonError("Person not found", 404)
  const parsed = await parseJsonBody(req, accountNoteCreateSchema)
  if ("error" in parsed) return parsed.error
  return controlled(async () => NextResponse.json(await noteOnPerson(SUBJECT_OF_USER_TYPE[type] as "customer" | "driver", id, parsed.data, auth.access), { status: 201 }))
}
