import { NextResponse } from "next/server"

import { campaignCopySchema } from "@workspace/ops-contracts"

import { auditFromCustomerUser } from "@/lib/audit"
import { jsonError, parseId, parseJsonBody, requireCustomerPermissionAccess } from "@/lib/api-utils"
import { copyCampaign } from "@/lib/campaigns/duplicate-campaign"
import { prisma } from "@/lib/prisma"

type Params = { params: Promise<{ id: string }> }

/** Copy a campaign into a draft: to run it again, extend it, or add budget to it. 201 for a new draft, 200 for the
 * linked one already open. */
export async function POST(req: Request, { params }: Params) {
  const auth = await requireCustomerPermissionAccess("campaigns:write")
  if (auth.error) return auth.error
  const { orgId, userId } = auth.access

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)

  const flag = await prisma.platformFlag.findUnique({ where: { key: "campaign_copies" }, select: { enabled: true } })
  if (!flag?.enabled) return jsonError("Campaigns can't be copied right now. Create a new one instead.", 409)

  if (!(await prisma.campaign.findFirst({ where: { id, org_id: orgId }, select: { id: true } }))) return jsonError("Not found", 404)
  const parsed = await parseJsonBody(req, campaignCopySchema)
  if ("error" in parsed) return parsed.error

  const { copy, error } = await copyCampaign({ orgId, userId }, id, parsed.data.mode)
  if (error) return error
  if (!copy.existing) {
    await auditFromCustomerUser(userId, {
      action: "create",
      entity_type: "campaign",
      entity_id: copy.campaign.id,
      summary: `Campaign #${copy.campaign.id} "${copy.campaign.name}" made from #${id} (${parsed.data.mode.replace("_", " ")})`,
    })
  }
  return NextResponse.json(copy, { status: copy.existing ? 200 : 201 })
}
