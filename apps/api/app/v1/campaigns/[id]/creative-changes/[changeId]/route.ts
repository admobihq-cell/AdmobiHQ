import { NextResponse } from "next/server"

import { creativeChangeReviewSchema } from "@workspace/ops-contracts"

import { jsonError, parseId, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { reviewCreativeChange } from "@/lib/campaigns/creative-changes"
import { loadOpsCampaign } from "@/lib/campaigns/ops-campaign"

type Params = { params: Promise<{ id: string; changeId: string }> }

/** Approve or reject new artwork, or say it is loaded on the screens. Answers with the campaign as it is now. */
export async function PATCH(req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const { id: rawId, changeId: rawChangeId } = await params
  const id = parseId(rawId)
  const changeId = parseId(rawChangeId)
  if (!id || !changeId) return jsonError("Invalid id", 400)
  const parsed = await parseJsonBody(req, creativeChangeReviewSchema)
  if ("error" in parsed) return parsed.error

  const result = await reviewCreativeChange(auth.access, id, changeId, parsed.data)
  if (!result.ok) return jsonError(result.error, result.status)
  return NextResponse.json(await loadOpsCampaign(id))
}
