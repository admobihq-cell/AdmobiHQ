import { NextResponse } from "next/server"

import { mediaUploadTicketRequestSchema } from "@workspace/ops-contracts"

import { jsonError, parseJsonBody, requireCustomerAccess } from "@/lib/api-utils"
import { createUploadTicket } from "@/lib/campaigns/media-asset-store"

/** A signed upload for one new file. Both ways in use it — the library's
 * upload (`media:write`) and a campaign's inline upload (`creatives:write`) —
 * so either permission is enough. Nothing is saved until the file is
 * registered with POST /v1/customer/media or a campaign's creatives route. */
export async function POST(req: Request) {
  const auth = await requireCustomerAccess()
  if (auth.error) return auth.error
  const { access } = auth
  if (
    !access.isOwner &&
    !access.permissions.has("media:write") &&
    !access.permissions.has("creatives:write")
  ) {
    console.warn("[authz] 403 forbidden")
    return jsonError('Forbidden — "media:write" access required', 403)
  }

  const parsed = await parseJsonBody(req, mediaUploadTicketRequestSchema)
  if ("error" in parsed) return parsed.error

  const result = createUploadTicket(access.orgId, parsed.data)
  if (result.error) return result.error
  return NextResponse.json(result.ticket, { status: 201 })
}
