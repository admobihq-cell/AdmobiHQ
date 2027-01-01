import { NextResponse } from "next/server"

import { creativeChangeCreateSchema } from "@workspace/ops-contracts"

import { jsonError, parseId, parseJsonBody, requireCustomerPermissionAccess } from "@/lib/api-utils"
import { getOwnedCampaign } from "@/lib/campaigns/campaign-store"
import { requestCreativeChange } from "@/lib/campaigns/creative-changes"
import { prisma } from "@/lib/prisma"

type Params = { params: Promise<{ id: string }> }

/** Send new artwork for an approved campaign. The current artwork plays on until ops has approved and loaded it. */
export async function POST(req: Request, { params }: Params) {
  const auth = await requireCustomerPermissionAccess("creatives:write")
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)

  // It stops new changes only: one already open can still be cancelled, reviewed and loaded.
  const flag = await prisma.platformFlag.findUnique({ where: { key: "artwork_changes" }, select: { enabled: true } })
  if (!flag?.enabled) return jsonError("Artwork on an approved campaign can't be replaced right now. Contact support if something is wrong.", 409)

  const campaign = await getOwnedCampaign(auth.access.orgId, id)
  if (!campaign) return jsonError("Not found", 404)
  const parsed = await parseJsonBody(req, creativeChangeCreateSchema)
  if ("error" in parsed) return parsed.error

  const { change, error } = await requestCreativeChange(auth.access, campaign, parsed.data)
  return error ?? NextResponse.json(change, { status: 201 })
}
