import { NextResponse } from "next/server"

import { campaignUpdateSchema } from "@workspace/ops-contracts"

import { auditFromCustomerUser } from "@/lib/audit"
import { jsonError, parseId, parseJsonBody, requireCustomerPermissionAccess } from "@/lib/api-utils"
import { resolveCampaignAuthorName } from "@/lib/advertiser/advertiser-org"
import { toCampaignDto, toDayIso } from "@/lib/campaigns/campaign-dto"
import { CAMPAIGN_DETAIL_INCLUDE, EDITABLE_STATUSES, getOwnedCampaign } from "@/lib/campaigns/campaign-store"
import { holdsFunds } from "@/lib/payments/funding"
import { prisma } from "@/lib/prisma"

type Params = { params: Promise<{ id: string }> }

export async function GET(_req: Request, { params }: Params) {
  const auth = await requireCustomerPermissionAccess("campaigns:read", { allow: "suspended_org" })
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)

  const campaign = await prisma.campaign.findFirst({ where: { id, org_id: auth.access.orgId }, include: CAMPAIGN_DETAIL_INCLUDE })
  if (!campaign) return jsonError("Not found", 404)

  return NextResponse.json(
    toCampaignDto(campaign, undefined, null, await resolveCampaignAuthorName(campaign.clerk_user_id)),
  )
}

export async function PATCH(req: Request, { params }: Params) {
  const auth = await requireCustomerPermissionAccess("campaigns:write")
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)

  const campaign = await getOwnedCampaign(auth.access.orgId, id)
  if (!campaign) return jsonError("Not found", 404)
  if (!EDITABLE_STATUSES.has(campaign.status)) {
    return jsonError(`Campaign can't be edited while status is "${campaign.status}"`, 409)
  }

  const parsed = await parseJsonBody(req, campaignUpdateSchema)
  if ("error" in parsed) return parsed.error
  const { starts_on, ends_on, ...rest } = parsed.data

  // The charge is the budget (spec §5.4): once paid, it can't move. Dates,
  // market, format and creative stay editable.
  if (
    campaign.funded_at &&
    rest.budget_kes !== undefined &&
    Number(rest.budget_kes) !== Number(campaign.budget_kes)
  ) {
    return jsonError("Budget is locked once a campaign is funded", 409)
  }

  // A half-open window is only valid across a whole record: the schema can't
  // catch "PATCH ends_on earlier than the starts_on already in the row", so
  // check the merged result here.
  const nextStart =
    starts_on !== undefined ? starts_on : campaign.starts_on && toDayIso(campaign.starts_on)
  const nextEnd = ends_on !== undefined ? ends_on : campaign.ends_on && toDayIso(campaign.ends_on)
  if (nextStart && nextEnd && nextEnd < nextStart) {
    return jsonError("The flight can't end before it starts", 400)
  }

  // A funded campaign whose flight has passed no longer holds its money: that
  // credit may since have funded another campaign or been refunded. Editing it
  // back to life must pay again, so it stops being funded (spec §5.4).
  const lapsed = campaign.funded_at != null && !holdsFunds(campaign)

  // Conditional on what was checked above: a submit or review landing at the
  // same moment (status change, or funding that locks the budget) wins.
  const { count } = await prisma.campaign.updateMany({
    where: { id, org_id: auth.access.orgId, status: campaign.status, funded_at: campaign.funded_at },
    data: {
      ...rest,
      ...(lapsed ? { funded_at: null } : {}),
      ...(starts_on !== undefined
        ? { starts_on: starts_on ? new Date(`${starts_on}T00:00:00Z`) : null }
        : {}),
      ...(ends_on !== undefined
        ? { ends_on: ends_on ? new Date(`${ends_on}T00:00:00Z`) : null }
        : {}),
    },
  })
  if (count === 0) return jsonError("The campaign changed while you were editing it. Refresh and try again.", 409)
  const updated = await prisma.campaign.findUniqueOrThrow({ where: { id }, include: CAMPAIGN_DETAIL_INCLUDE })

  await auditFromCustomerUser(auth.access.userId, {
    action: "update",
    entity_type: "campaign",
    entity_id: id,
    summary: `Campaign #${id} "${updated.name}" updated`,
  })

  return NextResponse.json(toCampaignDto(updated))
}

/** Drafts only. Anything that has been submitted is part of the review record,
 * so it is cancelled (a status change) rather than erased. */
export async function DELETE(_req: Request, { params }: Params) {
  const auth = await requireCustomerPermissionAccess("campaigns:write")
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)

  const campaign = await getOwnedCampaign(auth.access.orgId, id)
  if (!campaign) return jsonError("Not found", 404)
  if (campaign.status !== "draft") {
    return jsonError(`Only a draft can be deleted — this one is "${campaign.status}"`, 409)
  }

  // Attachments cascade away with the campaign. The files stay in the org's
  // Media Library — another campaign may be using them.
  // Conditional: a payment landing now submits the campaign, and it must not vanish from under it.
  const { count } = await prisma.campaign.deleteMany({ where: { id, status: "draft" } })
  if (count === 0) return jsonError("The campaign changed while you were deleting it. Refresh and try again.", 409)

  await auditFromCustomerUser(auth.access.userId, {
    action: "delete",
    entity_type: "campaign",
    entity_id: id,
    summary: `Campaign #${id} "${campaign.name}" deleted`,
  })

  return NextResponse.json({ success: true })
}
