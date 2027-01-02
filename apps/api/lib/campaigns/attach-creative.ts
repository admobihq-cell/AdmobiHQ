import { NextResponse } from "next/server"
import type { z } from "zod"

import {
  campaignCreativeUploadSchema,
  checkCreativeForFormat,
  specsForFormat,
  type CampaignFormat,
  type CreativeSlot,
} from "@workspace/ops-contracts"

import { jsonError } from "@/lib/api-utils"
import { destroyCampaignCreative } from "@/lib/campaigns/campaign-creative-storage"
import { toCampaignCreativeDto } from "@/lib/campaigns/campaign-dto"
import { CAMPAIGN_LOCKED, videoTooLong, whileEditable, type CampaignWithCreatives } from "@/lib/campaigns/campaign-store"
import { claimDirectUpload, mediaAssetCreateData, type StoredCreativeFile } from "@/lib/campaigns/media-asset-store"
import { prisma } from "@/lib/prisma"

/** Whoever adds the file: a signed-in advertiser, or ops / a booking link (no customer account, so a
 * label says who). `audit` writes the activity row as that person. */
export type CreativeActor = {
  orgId: number
  userId: string | null
  label?: string
  /** What to do about a video that is too long, when they can't change the ad length. */
  videoAdvice?: string
  audit: (event: { action: string; entity_type: string; entity_id: number; summary: string }) => Promise<void>
}

/** Whether a file fits this campaign's panel(s). Dimensions come from
 * Cloudinary's upload response — the only trustworthy source; a client-side
 * check is a convenience, not a gate. A file with no readable dimensions is
 * let through, as it always has been. */
export function checkAgainstFormat(format: CampaignFormat, width: number | null, height: number | null) {
  return width != null && height != null
    ? checkCreativeForFormat(format, width, height)
    : { level: "ok" as const, ok: true, message: undefined }
}

export function formatMismatch(format: CampaignFormat, message: string | undefined) {
  return jsonError(message ?? "Creative doesn't match the panel", 400, {
    specs: specsForFormat(format).map((spec) => ({
      format: spec.format,
      label: spec.label,
      aspect: spec.aspectLabel,
      width: spec.recommendedWidthPx,
      height: spec.recommendedHeightPx,
    })),
  })
}

export function validationError(error: z.ZodError) {
  return jsonError("Validation failed", 400, error.flatten())
}

/** Deletes an upload we turned down, unless it was saved: of two clicks on one upload, the one refused must
 * not delete the file the other just attached. */
export async function discardUpload({ uploaded, resourceType }: StoredCreativeFile): Promise<void> {
  const saved = await prisma.mediaAsset.findUnique({ where: { cloudinary_public_id: uploaded.publicId }, select: { id: true } })
  if (!saved) await destroyCampaignCreative(uploaded.publicId, resourceType)
}

export async function attachDirectUpload(body: unknown, campaign: CampaignWithCreatives, actor: CreativeActor) {
  const parsed = campaignCreativeUploadSchema.safeParse(body)
  if (!parsed.success) return validationError(parsed.error)
  const { slot, ...upload } = parsed.data

  const result = await claimDirectUpload(actor.orgId, upload)
  if (result.error) return result.error
  return attachNewFile(campaign, actor, { stored: result.stored, filename: upload.filename, slot })
}

export async function attachNewFile(
  campaign: CampaignWithCreatives,
  actor: CreativeActor,
  input: { stored: StoredCreativeFile; filename: string | undefined; slot: CreativeSlot; source?: string },
) {
  const { stored, filename, slot, source } = input
  const format = campaign.format as CampaignFormat
  const check = checkAgainstFormat(format, stored.uploaded.width, stored.uploaded.height)
  if (!check.ok) {
    // Roll the upload back: the advertiser picked this file for this campaign,
    // so a file that can't run here shouldn't be left sitting in their library.
    await discardUpload(stored)
    return formatMismatch(format, check.message)
  }
  const tooLong = videoTooLong(campaign, stored.uploaded, actor.videoAdvice)
  if (tooLong) {
    await discardUpload(stored)
    return jsonError(tooLong, 400)
  }

  const created = await whileEditable(campaign.id, (tx) =>
    tx.campaignCreative.create({
      data: {
        campaign: { connect: { id: campaign.id } },
        slot,
        // Every upload lands in the org's Media Library, so it can be reused on
        // another campaign without uploading it again.
        media_asset: {
          create: mediaAssetCreateData({ orgId: actor.orgId, userId: actor.userId, label: actor.label, filename, stored, source }),
        },
      },
      include: { media_asset: true },
    }),
  ).catch(async (error: unknown) => {
    await discardUpload(stored).catch((left) => console.error("[media] a file may be left behind:", stored.uploaded.publicId, left))
    throw error
  })
  if (!created) {
    await discardUpload(stored)
    return jsonError(CAMPAIGN_LOCKED, 409)
  }

  await actor.audit({
    action: "create",
    entity_type: "campaign_creative",
    entity_id: created.id,
    summary: `Campaign #${campaign.id} creative uploaded (${stored.resourceType})`,
  })

  return NextResponse.json(
    // A "warn" is not a failure — the creative is saved and the UI surfaces
    // the note so the advertiser can decide whether to replace it.
    { ...toCampaignCreativeDto(created), warning: check.level === "warn" ? check.message : null },
    { status: 201 },
  )
}
