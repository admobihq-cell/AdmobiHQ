import { NextResponse } from "next/server"

import { jsonError, parseId, requireCustomerPermissionAccess } from "@/lib/api-utils"
import { getOwnedCampaign } from "@/lib/campaigns/campaign-store"
import { cancelCreativeChange } from "@/lib/campaigns/creative-changes"

type Params = { params: Promise<{ id: string; changeId: string }> }

/** Cancel an artwork change that isn't on the screens yet. The file stays in the library. */
export async function DELETE(_req: Request, { params }: Params) {
  const auth = await requireCustomerPermissionAccess("creatives:write", { allow: "suspended_org" })
  if (auth.error) return auth.error

  const { id: rawId, changeId: rawChangeId } = await params
  const id = parseId(rawId)
  const changeId = parseId(rawChangeId)
  if (!id || !changeId) return jsonError("Invalid id", 400)
  const campaign = await getOwnedCampaign(auth.access.orgId, id)
  if (!campaign) return jsonError("Not found", 404)

  const { change, error } = await cancelCreativeChange(auth.access, campaign, changeId)
  return error ?? NextResponse.json(change)
}
