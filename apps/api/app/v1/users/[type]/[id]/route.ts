import { NextResponse } from "next/server"

import { controlled, isUserType } from "@/lib/access/account-controls"
import { accountPerson } from "@/lib/access/account-person"
import { jsonError, requireOpsAdminAccess } from "@/lib/api-utils"

type Params = { params: Promise<{ type: string; id: string }> }

/** One advertiser or driver: details, restrictions, notes and history. */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireOpsAdminAccess()
  if (auth.error) return auth.error
  const { type, id } = await params
  if (!isUserType(type)) return jsonError("Person not found", 404)
  return controlled(async () => NextResponse.json(await accountPerson(type, id)))
}
