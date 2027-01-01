import type { OpsCampaignDto } from "@workspace/ops-contracts"

import { restrictionNow } from "@/lib/access/restrictions"
import { resolveCampaignAuthorName } from "@/lib/advertiser/advertiser-org"
import { getOrgNameForOrgId } from "@/lib/advertiser/advertiser-org-name"
import { toCampaignDto } from "@/lib/campaigns/campaign-dto"
import { CAMPAIGN_DETAIL_INCLUDE, type CampaignDetail } from "@/lib/campaigns/campaign-store"
import { prisma } from "@/lib/prisma"

const artworkKey = (creatives: { media_asset_id: number; slot: string }[]) =>
  creatives.map((c) => `${c.media_asset_id}|${c.slot}`).sort().join()

/** While it waits for review: the organization's latest approved campaign with exactly this artwork. Only a hint,
 * the campaign still goes through review. */
async function sameArtworkAs(campaign: CampaignDetail): Promise<{ id: number; name: string } | null> {
  const [first] = campaign.creatives
  if (!first || campaign.status !== "submitted" || campaign.org_id == null) return null
  const candidates = await prisma.campaign.findMany({
    where: { org_id: campaign.org_id, status: "approved", id: { not: campaign.id }, creatives: { some: { media_asset_id: first.media_asset_id } } },
    orderBy: { id: "desc" },
    select: { id: true, name: true, creatives: { select: { media_asset_id: true, slot: true } } },
  })
  const match = candidates.find((c) => artworkKey(c.creatives) === artworkKey(campaign.creatives))
  return match ? { id: match.id, name: match.name } : null
}

/** One campaign for ops, or null. The only place that fills in what an advertiser must never see: never use it in a
 * customer route. */
export async function loadOpsCampaign(id: number): Promise<OpsCampaignDto | null> {
  const campaign = await prisma.campaign.findUnique({ where: { id }, include: CAMPAIGN_DETAIL_INCLUDE })
  if (!campaign) return null
  const [companyName, authorName, same_artwork_as, suspension, answers] = await Promise.all([
    getOrgNameForOrgId(campaign.org_id),
    resolveCampaignAuthorName(campaign.clerk_user_id),
    sameArtworkAs(campaign),
    campaign.org_id === null ? null : restrictionNow("org", campaign.org_id),
    prisma.campaignFeedback.findMany({
      where: { campaign_id: id, score: { not: null }, submitted_at: { not: null } },
      orderBy: { submitted_at: "desc" },
      select: { id: true, score: true, comment: true, submitted_at: true },
    }),
  ])
  return {
    ...toCampaignDto(campaign, undefined, companyName, authorName),
    same_artwork_as,
    org_suspended: suspension !== null,
    feedback: answers.map((a) => ({ id: a.id, score: a.score!, comment: a.comment, submitted_at: a.submitted_at!.toISOString() })),
  }
}
