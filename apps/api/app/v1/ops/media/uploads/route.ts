import { NextResponse } from "next/server"

import { OPS_MEDIA_PERMISSIONS, mediaUploadTicketRequestSchema } from "@workspace/ops-contracts"

import { parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { createUploadTicket } from "@/lib/campaigns/media-asset-store"

/** A signed upload for one new file. Nothing is saved until POST /v1/ops/media. */
export async function POST(req: Request) {
  const auth = await requireOpsPermissionAccess(OPS_MEDIA_PERMISSIONS)
  if (auth.error) return auth.error

  const parsed = await parseJsonBody(req, mediaUploadTicketRequestSchema)
  if ("error" in parsed) return parsed.error
  const result = createUploadTicket("ops", parsed.data)
  return result.error ?? NextResponse.json(result.ticket, { status: 201 })
}
