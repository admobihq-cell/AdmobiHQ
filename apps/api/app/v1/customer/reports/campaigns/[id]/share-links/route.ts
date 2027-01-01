import { NextResponse } from "next/server"

import { auditFromCustomerUser } from "@/lib/audit"
import { jsonError, parseId, requireCustomerPermissionAccess } from "@/lib/api-utils"
import { flagLaunchedAt } from "@/lib/platform-flags"
import { prisma } from "@/lib/prisma"
import { checkRateLimit } from "@/lib/rate-limit"
import { createShareLink, listShareLinks } from "@/lib/reports/share-links"

type Params = { params: Promise<{ id: string }> }

const findCampaign = async (orgId: number, rawId: string) => {
  const id = parseId(rawId)
  return id ? prisma.campaign.findFirst({ where: { id, org_id: orgId }, select: { id: true, name: true, status: true, starts_on: true, ends_on: true } }) : null
}

/** The links to one campaign's report: who made each, and whether it still works. Never the address. */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireCustomerPermissionAccess("reports:read", { allow: "suspended_org" })
  if (auth.error) return auth.error
  const { orgId } = auth.access
  const campaign = await findCampaign(orgId, (await params).id)
  if (!campaign) return jsonError("Not found", 404)
  return NextResponse.json({ items: await listShareLinks(orgId, campaign.id) })
}

/** Makes a read-only link that works for 30 days and never shows money. Its address is in this answer only. */
export async function POST(req: Request, { params }: Params) {
  const auth = await requireCustomerPermissionAccess("campaigns:write")
  if (auth.error) return auth.error
  const { orgId, userId } = auth.access
  const campaign = await findCampaign(orgId, (await params).id)
  if (!campaign) return jsonError("Not found", 404)
  if (!(await flagLaunchedAt("campaign_reports"))) return jsonError("Reports can't be shared right now.", 409)
  if (campaign.status !== "approved") return jsonError("Only an approved campaign's report can be shared.", 409)
  if (!campaign.starts_on || !campaign.ends_on) return jsonError("This campaign has no dates yet, so there's no report to share.", 409)
  const limited = await checkRateLimit(req, "report-link-create", { limit: 20, windowSeconds: 3600, identifier: userId })
  if (limited) return limited

  const link = await createShareLink(orgId, campaign.id, userId)
  await auditFromCustomerUser(userId, {
    action: "create", entity_type: "campaign", entity_id: campaign.id, summary: `Made a report link for campaign #${campaign.id} "${campaign.name}"`,
  })
  return NextResponse.json(link, { status: 201 })
}
