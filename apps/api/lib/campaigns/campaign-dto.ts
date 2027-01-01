import type { Campaign, CampaignCreativeChange, MediaAsset } from "@prisma/client"
import { campaignFlightPhase, toDayIso, orgDisplayName } from "@workspace/ops-contracts"
import type {
  CampaignBoardItemDto,
  CampaignCreativeDto,
  CampaignDto,
  CampaignListItemDto,
  CreativeChangeDto,
  CreativeChangeStatus,
  LinkedCampaignMode,
  OpenCreativeChangeStatus,
} from "@workspace/ops-contracts"

import type { CampaignCreativeWithAsset, CampaignDetail } from "@/lib/campaigns/campaign-store"

/** Both live in contracts because apps/ops derives the same phase from its own
 * Prisma query when it renders the campaigns table server-side. Re-exported
 * under the names the campaign routes and tests already import. */
export { campaignFlightPhase as flightPhase, toDayIso }

export function toCampaignCreativeDto(creative: CampaignCreativeWithAsset): CampaignCreativeDto {
  const asset = creative.media_asset
  return {
    id: creative.id,
    media_asset_id: asset.id,
    name: asset.name,
    resource_type: asset.resource_type,
    content_type: asset.content_type,
    size_bytes: asset.size_bytes,
    width: asset.width,
    height: asset.height,
    // Prisma Decimal is not JSON-safe, so it crosses the wire as a string.
    duration_seconds: asset.duration_seconds?.toString() ?? null,
    original_filename: asset.original_filename,
    slot: creative.slot,
    created_at: creative.created_at.toISOString(),
  }
}

/** Shared with the customer, so nothing about who reviewed or loaded it. */
export function toCreativeChangeDto(change: CampaignCreativeChange & { media_asset: MediaAsset | null }): CreativeChangeDto {
  const file = change.media_asset
  return {
    id: change.id,
    campaign_id: change.campaign_id,
    status: change.status as CreativeChangeStatus,
    slot: change.slot,
    old_creative_id: change.old_creative_id,
    old_name: change.old_name,
    new_name: change.new_name,
    new_file: file && {
      media_asset_id: file.id,
      resource_type: file.resource_type,
      content_type: file.content_type,
      duration_seconds: file.duration_seconds?.toString() ?? null,
    },
    review_reason: change.review_reason,
    reviewed_at: change.reviewed_at?.toISOString() ?? null,
    loaded_at: change.loaded_at?.toISOString() ?? null,
    created_at: change.created_at.toISOString(),
  }
}

/** Only for a campaign read with CAMPAIGN_DETAIL_INCLUDE. Without the link, a leftover `continues_mode` means nothing. */
function linksAndChanges(c: Campaign & Partial<CampaignDetail>, today?: Date): Pick<CampaignDto, "creative_changes" | "continues" | "continued_by"> {
  if (!c.creativeChanges || !c.continuedBy) return {}
  return {
    creative_changes: c.creativeChanges.map(toCreativeChangeDto),
    continues: c.continuesCampaign ? { ...c.continuesCampaign, mode: (c.continues_mode ?? "extend") as LinkedCampaignMode } : null,
    continued_by: c.continuedBy.map((x) => ({ id: x.id, name: x.name, phase: campaignFlightPhase(x.status, x.starts_on, x.ends_on, today) })),
  }
}

export function toCampaignDto(
  campaign: Campaign & { creatives: CampaignCreativeWithAsset[] } & Partial<Omit<CampaignDetail, keyof Campaign | "creatives">>,
  today?: Date,
  /** Resolved from AdvertiserOrg via campaign.org_id by ops routes.
   * Customer-facing routes pass nothing — an advertiser knows their own company. */
  companyName?: string | null,
  /** Display name of the member who authored it, resolved from
   * campaign.clerk_user_id. Null for pre-org campaigns. */
  createdByName?: string | null,
): CampaignDto {
  return {
    id: campaign.id,
    name: campaign.name,
    company_name: companyName ?? null,
    org_id: campaign.org_id ?? null,
    objective: campaign.objective,
    market: campaign.market,
    corridors: campaign.corridors,
    format: campaign.format,
    notes: campaign.notes,
    budget_kes: campaign.budget_kes?.toString() ?? null,
    slot_seconds: campaign.slot_seconds,
    dayparts: campaign.dayparts,
    bikes: campaign.bikes,
    bike_sides: campaign.bike_sides,
    plays_booked: campaign.plays_booked,
    starts_on: campaign.starts_on ? toDayIso(campaign.starts_on) : null,
    ends_on: campaign.ends_on ? toDayIso(campaign.ends_on) : null,
    status: campaign.status,
    flight_phase: campaignFlightPhase(campaign.status, campaign.starts_on, campaign.ends_on, today),
    submitted_at: campaign.submitted_at?.toISOString() ?? null,
    reviewed_at: campaign.reviewed_at?.toISOString() ?? null,
    funded_at: campaign.funded_at?.toISOString() ?? null,
    review_reason: campaign.review_reason,
    booked_by_ops: campaign.booked_by_ops_id != null,
    contact_name: campaign.contact_name,
    contact_email: campaign.contact_email,
    contact_phone: campaign.contact_phone,
    created_by_name: createdByName ?? null,
    created_at: campaign.created_at.toISOString(),
    updated_at: campaign.updated_at.toISOString(),
    creatives: campaign.creatives.map(toCampaignCreativeDto),
    ...linksAndChanges(campaign, today),
  }
}

type ListRow = Campaign & {
  _count: { creatives: number }
  org: { name: string; deleted_at: Date | null } | null
  /** Its open artwork change, for a list that asks for it: `{ where: OPEN_CHANGE, select: { status: true } }`. */
  creativeChanges?: { status: string }[]
}

/** Flattened row for the ops campaigns table — the detail view fetches the
 * full CampaignDto separately, so this deliberately omits creatives, notes and
 * corridors. */
export function toCampaignListItemDto(
  campaign: ListRow,
  today?: Date,
): CampaignListItemDto {
  return {
    id: campaign.id,
    name: campaign.name,
    contact_email: campaign.contact_email,
    advertiser_org_name: orgDisplayName(campaign.org),
    market: campaign.market,
    format: campaign.format,
    budget_kes: campaign.budget_kes?.toString() ?? null,
    starts_on: campaign.starts_on ? toDayIso(campaign.starts_on) : null,
    ends_on: campaign.ends_on ? toDayIso(campaign.ends_on) : null,
    status: campaign.status,
    flight_phase: campaignFlightPhase(campaign.status, campaign.starts_on, campaign.ends_on, today),
    creative_count: campaign._count.creatives,
    submitted_at: campaign.submitted_at?.toISOString() ?? null,
    created_at: campaign.created_at.toISOString(),
    funded_at: campaign.funded_at?.toISOString() ?? null,
    continues_campaign_id: campaign.continues_campaign_id,
    adds_budget: campaign.continues_campaign_id !== null && campaign.continues_mode === "add_budget",
    ...(campaign.creativeChanges ? { artwork_change: (campaign.creativeChanges[0]?.status as OpenCreativeChangeStatus | undefined) ?? null } : {}),
  }
}

export function toCampaignBoardItemDto(
  campaign: ListRow,
  today?: Date,
): CampaignBoardItemDto {
  return {
    ...toCampaignListItemDto(campaign, today),
    reviewed_at: campaign.reviewed_at?.toISOString() ?? null,
    reviewed_by_email: campaign.reviewed_by_email,
    review_reason: campaign.review_reason,
  }
}
