import { NextResponse } from "next/server"

import { jsonError, parseId, requireOpsPermissionAccess } from "@/lib/api-utils"
import { loadOpsCampaign } from "@/lib/campaigns/ops-campaign"

type Params = { params: Promise<{ id: string }> }

export async function GET(_req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)

  const campaign = await loadOpsCampaign(id)
  return campaign ? NextResponse.json(campaign) : jsonError("Not found", 404)
}
