import { MESSAGE_ONLY, bookingMediaSchema, type CampaignFormat } from "@workspace/ops-contracts"

import { jsonError } from "@/lib/api-utils"
import { ALREADY_ON_CAMPAIGN, attachNewFile, checkAgainstFormat, formatMismatch, validationError, type CreativeActor } from "@/lib/campaigns/attach-creative"
import { CAMPAIGN_FULL, MAX_CREATIVES_PER_CAMPAIGN, buildMediaAssetPublicId } from "@/lib/campaigns/campaign-creative-storage"
import { videoTooLong, type CampaignWithCreatives } from "@/lib/campaigns/campaign-store"
import { opsMediaSource } from "@/lib/campaigns/media-asset-store"
import { findOpsMedia } from "@/lib/ops-media/media-store"
import { copyPrivateAsset, type PrivateResourceType } from "@/lib/storage/private-media"

/**
 * Puts a file from the ops Media Manager on a booking as the customer's own copy, in their library. From then on the two
 * have nothing to do with each other.
 */
export async function attachOpsMedia(body: unknown, campaign: CampaignWithCreatives & { org_id: number }, actor: CreativeActor) {
  const parsed = bookingMediaSchema.safeParse(body)
  if (!parsed.success) return validationError(parsed.error)
  const file = await findOpsMedia(parsed.data.opsMediaId)
  if (!file) return jsonError("That file is no longer in the Media Manager", 404)
  if (!file.cloudinary_public_id) return jsonError(MESSAGE_ONLY, 400)

  // All checked again on the copy. Here it saves copying a file that can't be used.
  const source = opsMediaSource(file.id)
  if (campaign.creatives.some((c) => c.slot === parsed.data.slot && c.media_asset.source === source)) return jsonError(ALREADY_ON_CAMPAIGN, 409)
  if (campaign.creatives.length >= MAX_CREATIVES_PER_CAMPAIGN) return jsonError(CAMPAIGN_FULL, 400)
  const check = checkAgainstFormat(campaign.format as CampaignFormat, file.width, file.height)
  if (!check.ok) return formatMismatch(campaign.format as CampaignFormat, check.message)
  const tooLong = videoTooLong(campaign, { width: file.width, height: file.height, durationSeconds: file.duration_seconds === null ? null : Number(file.duration_seconds) }, actor.videoAdvice)
  if (tooLong) return jsonError(tooLong, 400)

  const resourceType = file.resource_type as PrivateResourceType
  let uploaded
  try {
    uploaded = await copyPrivateAsset(file.cloudinary_public_id, buildMediaAssetPublicId(campaign.org_id, crypto.randomUUID()), resourceType, file.content_type)
  } catch (error) {
    console.error("[ops media] copying to a booking failed:", error)
    return jsonError("We couldn't copy that file. Try again in a moment.", 502)
  }
  return attachNewFile(campaign, actor, { stored: { resourceType, uploaded }, filename: file.name, slot: parsed.data.slot, source })
}
