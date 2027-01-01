import { NextResponse } from "next/server"

import { orgBroadcastPreviewSchema } from "@workspace/ops-contracts"

import { jsonError, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { previewOrgBroadcast } from "@/lib/push/broadcast-orgs"

export async function POST(req: Request) {
  const auth = await requireOpsPermissionAccess("announcements")
  if (auth.error) return auth.error

  const parsed = await parseJsonBody(req, orgBroadcastPreviewSchema)
  if ("error" in parsed) return parsed.error

  try {
    return NextResponse.json(await previewOrgBroadcast(parsed.data.org_ids, parsed.data.member_scope, parsed.data.channels))
  } catch (error) {
    console.error("[notifications/broadcast-orgs/preview]", error)
    return jsonError("Failed to count recipients", 500)
  }
}
