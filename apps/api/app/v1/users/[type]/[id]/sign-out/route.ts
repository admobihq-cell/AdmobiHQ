import { NextResponse } from "next/server"

import { SUBJECT_OF_USER_TYPE, type SignOutResultDto } from "@workspace/ops-contracts"

import { controlled, isUserType, signOutEverywhere } from "@/lib/access/account-controls"
import { jsonError, requireOpsAdminAccess } from "@/lib/api-utils"

type Params = { params: Promise<{ type: string; id: string }> }

/** Ends every session of one person, and is "Try again" when a ban couldn't. */
export async function POST(_req: Request, { params }: Params) {
  const auth = await requireOpsAdminAccess()
  if (auth.error) return auth.error
  const { type, id } = await params
  if (!isUserType(type)) return jsonError("Person not found", 404)
  return controlled(async () =>
    NextResponse.json({ signedOut: await signOutEverywhere(SUBJECT_OF_USER_TYPE[type] as "customer" | "driver", id, auth.access) } satisfies SignOutResultDto),
  )
}
