import type { MediaAsset } from "@prisma/client"
import type { NextResponse } from "next/server"

import type { z } from "zod"

import {
  CREATIVE_FORMATS_LABEL,
  MEDIA_ASSET_NAME_MAX,
  type MediaAssetDto,
  type MediaUploadTicketDto,
  type directUploadSchema,
} from "@workspace/ops-contracts"

import { jsonError } from "@/lib/api-utils"
import {
  MAX_CREATIVE_BYTES,
  buildMediaAssetPublicId,
  resourceTypeForMime,
  uploadCampaignCreative,
  type MediaOwner,
} from "@/lib/campaigns/campaign-creative-storage"
import {
  destroyPrivateAsset,
  getPrivateAssetDetails,
  signPrivateUpload,
  type PrivateResourceType,
  type UploadedAsset,
} from "@/lib/storage/private-media"
import { OPEN_CHANGE } from "@/lib/campaigns/campaign-store"
import { prisma } from "@/lib/prisma"

/**
 * Media Library storage rules, shared by the two ways a file gets in: the
 * library's own upload and a campaign's inline upload. Both must accept and
 * reject exactly the same files, whether the file came through the API or
 * straight from the client with a ticket.
 */

export type DirectUploadInput = z.infer<typeof directUploadSchema>

export type StoredCreativeFile = { resourceType: PrivateResourceType; uploaded: UploadedAsset }

export function defaultAssetName(filename: string | null | undefined): string {
  return (filename?.trim() || "Untitled creative").slice(0, MEDIA_ASSET_NAME_MAX)
}

type StoreResult =
  | { stored: StoredCreativeFile; error?: undefined }
  | { stored?: undefined; error: NextResponse }

const MAX_MB = Math.floor(MAX_CREATIVE_BYTES / 1024 / 1024)

/** Cloudinary's detected format for each accepted type. Cloudinary reports
 * JPEG as "jpg" whichever extension the file had. */
const FORMAT_CONTENT_TYPES: Record<string, { resourceType: PrivateResourceType; contentType: string }> = {
  png: { resourceType: "image", contentType: "image/png" },
  jpg: { resourceType: "image", contentType: "image/jpeg" },
  gif: { resourceType: "image", contentType: "image/gif" },
  mp4: { resourceType: "video", contentType: "video/mp4" },
}

const ALLOWED_FORMATS: Record<PrivateResourceType, string[]> = {
  image: ["png", "jpg", "gif"],
  video: ["mp4"],
}

/** The file-level rules (type, size), before anything is stored. Says
 * nothing about whether it fits a panel — that depends on the campaign it is
 * attached to, and is checked there. Size is optional because a phone's
 * picker doesn't always know it; the stored size is checked again later. */
function checkCreativeFile(
  contentType: string,
  sizeBytes: number | undefined,
): { resourceType: PrivateResourceType; error?: undefined } | { resourceType?: undefined; error: NextResponse } {
  // The supplier's player decodes PNG, JPG, GIF and MP4 and nothing else.
  // Accepting anything wider would let creative pass ops review and then fail
  // silently on the vehicle.
  const resourceType = resourceTypeForMime(contentType)
  if (!resourceType) return { error: jsonError(`Creative must be ${CREATIVE_FORMATS_LABEL}`, 400) }
  if (sizeBytes === 0) return { error: jsonError("That file is empty", 400) }
  if (sizeBytes != null && sizeBytes > MAX_CREATIVE_BYTES) {
    return { error: jsonError(`Creative must be under ${MAX_MB}MB`, 400) }
  }
  return { resourceType }
}

/** Checks the file and stores it in Cloudinary through the API. Only works
 * for files under Vercel's 4.5MB request cap; clients use a ticket instead.
 * Kept for app builds that still send the file itself. */
export async function storeCreativeFile(orgId: number, file: File): Promise<StoreResult> {
  const checked = checkCreativeFile(file.type, file.size)
  if (checked.error) return { error: checked.error }
  const { resourceType } = checked

  try {
    const uploaded = await uploadCampaignCreative(
      file,
      buildMediaAssetPublicId(orgId, crypto.randomUUID()),
      resourceType,
    )
    return { stored: { resourceType, uploaded } }
  } catch (error) {
    console.error("[media] upload failed:", error)
    return { error: jsonError("Upload failed — please try again", 502) }
  }
}

/** Signs a direct-to-Cloudinary upload for a file this org, or ops, is about to add. */
export function createUploadTicket(
  owner: MediaOwner,
  input: { contentType: string; sizeBytes?: number },
): { ticket: MediaUploadTicketDto; error?: undefined } | { ticket?: undefined; error: NextResponse } {
  const checked = checkCreativeFile(input.contentType, input.sizeBytes)
  if (checked.error) return { error: checked.error }
  const { resourceType } = checked

  const uploadId = crypto.randomUUID()
  const signed = signPrivateUpload(
    buildMediaAssetPublicId(owner, uploadId),
    resourceType,
    ALLOWED_FORMATS[resourceType],
  )
  return { ticket: { uploadId, resourceType, ...signed } }
}

/**
 * Takes over a file the client uploaded with a ticket. The public_id is
 * rebuilt from the owner, so one org can't claim another's upload or ops's, and
 * everything saved about the file comes from Cloudinary, not the client. A
 * file that breaks the rules is deleted rather than left in storage.
 */
export async function claimDirectUpload(
  owner: MediaOwner,
  upload: DirectUploadInput,
): Promise<StoreResult> {
  const publicId = buildMediaAssetPublicId(owner, upload.uploadId)
  const resourceType: PrivateResourceType = upload.resourceType

  const saved = { where: { cloudinary_public_id: publicId }, select: { id: true } }
  const taken = owner === "ops" ? await prisma.opsMediaAsset.findUnique(saved) : await prisma.mediaAsset.findUnique(saved)
  if (taken) return { error: jsonError("That upload is already saved", 409) }

  let details
  try {
    details = await getPrivateAssetDetails(publicId, resourceType)
  } catch (error) {
    console.error("[media] reading a direct upload failed:", error)
    return { error: jsonError("Upload failed — please try again", 502) }
  }
  if (!details) return { error: jsonError("That upload didn't finish — please try again", 400) }

  const type = FORMAT_CONTENT_TYPES[details.format]
  const formatOk = type?.resourceType === resourceType
  if (!type || !formatOk || details.sizeBytes > MAX_CREATIVE_BYTES) {
    await destroyPrivateAsset(publicId, resourceType)
    const message = formatOk
      ? `Creative must be under ${MAX_MB}MB`
      : `Creative must be ${CREATIVE_FORMATS_LABEL}`
    return { error: jsonError(message, 400) }
  }

  return {
    stored: {
      resourceType,
      uploaded: {
        publicId,
        contentType: type.contentType,
        sizeBytes: details.sizeBytes,
        width: details.width,
        height: details.height,
        durationSeconds: details.durationSeconds,
      },
    },
  }
}

/** The media_assets row for a file that has just landed in Cloudinary. */
export function mediaAssetCreateData(input: {
  orgId: number
  /** Null when ops or a booking link added it; `label` then says who. */
  userId: string | null
  label?: string
  filename: string | null | undefined
  stored: StoredCreativeFile
  folderId?: number | null
  source?: string
}) {
  const { uploaded } = input.stored
  return {
    org_id: input.orgId,
    folder_id: input.folderId ?? null,
    name: defaultAssetName(input.filename),
    resource_type: input.stored.resourceType,
    cloudinary_public_id: uploaded.publicId,
    content_type: uploaded.contentType,
    size_bytes: uploaded.sizeBytes,
    // Stored eagerly: these are the fields the supplier screen API asks for,
    // and recovering them later would mean re-downloading every asset.
    width: uploaded.width,
    height: uploaded.height,
    duration_seconds: uploaded.durationSeconds,
    original_filename: input.filename || null,
    created_by_clerk_user_id: input.userId,
    uploaded_by_label: input.label ?? null,
    source: input.source,
  }
}

export const FROM_OPS_MEDIA = "ops_media:"

/** `source` of a customer's own copy of an ops file. It only says where the copy came from. */
export const opsMediaSource = (id: number) => `${FROM_OPS_MEDIA}${id}`

export function opsMediaIdOf(source: string): number | null {
  return source.startsWith(FROM_OPS_MEDIA) ? Number(source.slice(FROM_OPS_MEDIA.length)) : null
}

/** Which campaigns a file is on, or is about to be on through an open artwork change — for "used in N
 * campaigns" and the delete guard. */
export const MEDIA_ASSET_INCLUDE = {
  attachments: { select: { campaign: { select: { id: true, name: true } } } },
  creativeChanges: { where: OPEN_CHANGE, select: { campaign: { select: { id: true, name: true } } } },
} as const

export type MediaAssetWithCampaigns = MediaAsset & {
  attachments: { campaign: { id: number; name: string } }[]
  creativeChanges: { campaign: { id: number; name: string } }[]
}

/**
 * Returns the file only if this org owns it, and null otherwise — for both
 * "no such file" and "another org's file". Callers turn null into a 404, never
 * a 403, so nobody can enumerate the table. Same rule as getOwnedCampaign.
 */
export async function getOwnedMediaAsset(
  orgId: number,
  id: number,
): Promise<MediaAssetWithCampaigns | null> {
  const asset = await prisma.mediaAsset.findUnique({
    where: { id },
    include: MEDIA_ASSET_INCLUDE,
  })
  if (!asset || asset.org_id !== orgId) return null
  return asset
}

/** Same null-for-both rule as getOwnedMediaAsset. */
export async function getOwnedMediaFolder(orgId: number, id: number) {
  const folder = await prisma.mediaFolder.findUnique({ where: { id } })
  if (!folder || folder.org_id !== orgId) return null
  return folder
}

export function toMediaAssetDto(
  asset: MediaAssetWithCampaigns,
  /** Both resolved per request by the list route, the only reader that shows
   * them — same split as toCampaignDto's createdByName. */
  viewer?: { createdByName: string | null; starred: boolean },
): MediaAssetDto {
  // A file can sit in several slots of one campaign; people count campaigns.
  const campaigns = [
    ...new Map([...asset.attachments, ...asset.creativeChanges].map((a) => [a.campaign.id, a.campaign])).values(),
  ]
  return {
    id: asset.id,
    name: asset.name,
    resource_type: asset.resource_type,
    content_type: asset.content_type,
    size_bytes: asset.size_bytes,
    width: asset.width,
    height: asset.height,
    // Prisma Decimal is not JSON-safe, so it crosses the wire as a string.
    duration_seconds: asset.duration_seconds?.toString() ?? null,
    original_filename: asset.original_filename,
    status: asset.status,
    // Where ops got a file from is nothing for an advertiser to see.
    source: opsMediaIdOf(asset.source) === null ? asset.source : "upload",
    folder_id: asset.folder_id,
    starred: viewer?.starred ?? false,
    created_by_name: viewer?.createdByName ?? null,
    created_at: asset.created_at.toISOString(),
    campaigns,
  }
}
