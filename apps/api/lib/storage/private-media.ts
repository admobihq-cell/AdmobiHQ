import type { UploadApiOptions, UploadApiResponse } from "cloudinary"

import { cloudinary } from "@/lib/storage/cloudinary"

/**
 * Private file storage on Cloudinary, shared by driver documents (National ID,
 * profile photo, KRA PIN certificate, payout proof) and campaign creatives
 * (advertiser artwork for the taxi-top and delivery-bike LED panels).
 *
 * Everything here uses Cloudinary's "authenticated" delivery type, which
 * requires a signed URL to fetch — unlike the "upload"/public type this repo's
 * only other file-storage integration (Vercel Blob, see
 * app/v1/notifications/broadcast-image) uses for ops announcement images.
 *
 * The signed URL is generated and fetched server-side only, inside
 * fetchPrivateAsset below — it is never handed to a client. Callers expose
 * only the DB-assigned row id, never the Cloudinary public_id or any
 * Cloudinary URL.
 *
 * This module is deliberately generic over resource_type: driver documents are
 * always images, campaign creatives may be MP4 video, and a second copy of
 * this logic for video would drift from this one.
 */

export type PrivateResourceType = "image" | "video"

export type UploadedAsset = {
  publicId: string
  contentType: string
  sizeBytes: number
  /** Present for images and video; Cloudinary reports both. */
  width: number | null
  height: number | null
  /** Video only. */
  durationSeconds: number | null
}

/**
 * Streams the buffer to Cloudinary rather than inlining it as a base64 data
 * URI.
 *
 * The data-URI form (which the driver-document path used before this module
 * existed) inflates payloads by ~33% and runs into Cloudinary's data-URI size
 * ceiling: a 50MB creative becomes a ~67MB request and fails outright. The
 * stream form has no such inflation, and produces an identical stored asset,
 * so both callers use it.
 */
function uploadBuffer(buffer: Buffer, options: UploadApiOptions): Promise<UploadApiResponse> {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(options, (error, result) => {
      if (error) reject(error)
      else if (!result) reject(new Error("Cloudinary upload returned no result"))
      else resolve(result)
    })
    stream.end(buffer)
  })
}

// Accounts on Cloudinary's newer "Dynamic Folder Mode" only nest an asset
// under the Media Library folder tree if asset_folder is set explicitly —
// slashes in public_id alone (the legacy "Fixed Folder Mode" behavior) are
// NOT enough and everything lands in the account's default folder instead.
function assetFolderFor(publicId: string): string {
  return publicId.split("/").slice(0, -1).join("/")
}

export async function uploadPrivateAsset(
  file: File,
  publicId: string,
  resourceType: PrivateResourceType,
): Promise<UploadedAsset> {
  const arrayBuffer = await file.arrayBuffer()
  const buffer = Buffer.from(arrayBuffer)

  const result = await uploadBuffer(buffer, {
    public_id: publicId,
    asset_folder: assetFolderFor(publicId),
    type: "authenticated",
    resource_type: resourceType,
    overwrite: true,
  })

  return {
    publicId,
    contentType: file.type,
    sizeBytes: buffer.byteLength,
    // Read eagerly off the upload response: these are exactly the spec fields
    // the supplier screen APIs ask for, and recovering them later would mean
    // re-downloading every asset.
    width: typeof result.width === "number" ? result.width : null,
    height: typeof result.height === "number" ? result.height : null,
    durationSeconds: typeof result.duration === "number" ? result.duration : null,
  }
}

/**
 * Makes a second private file from one we already hold. Cloudinary reads the original itself, so the bytes never pass
 * through a function. After a failure nothing is left at `to`.
 */
export async function copyPrivateAsset(from: string, to: string, resourceType: PrivateResourceType, contentType: string): Promise<UploadedAsset> {
  try {
    const result = await cloudinary.uploader.upload(signedUrl(from, resourceType, {}), {
      public_id: to,
      asset_folder: assetFolderFor(to),
      type: "authenticated",
      resource_type: resourceType,
      overwrite: false,
    })
    return {
      publicId: to,
      contentType,
      sizeBytes: Number(result.bytes),
      width: typeof result.width === "number" ? result.width : null,
      height: typeof result.height === "number" ? result.height : null,
      durationSeconds: typeof result.duration === "number" ? result.duration : null,
    }
  } catch (error) {
    // An answer that never came can still have made the file.
    await destroyPrivateAsset(to, resourceType)
    throw error
  }
}

export type SignedUpload = { uploadUrl: string; fields: Record<string, string> }

/**
 * Lets a client upload straight to Cloudinary. A Vercel function refuses a
 * request body over 4.5MB, so a creative can't pass through the API.
 *
 * Every field is covered by the signature, so the client can't pick another
 * public_id, deliver it as public, or slip in another format. overwrite=false
 * means replaying the fields can't swap a file after it has been checked.
 * Cloudinary honours a signature for an hour.
 */
export function signPrivateUpload(
  publicId: string,
  resourceType: PrivateResourceType,
  allowedFormats: readonly string[],
): SignedUpload {
  const { cloud_name, api_key, api_secret } = cloudinary.config()
  if (!cloud_name || !api_key || !api_secret) throw new Error("Cloudinary is not configured")

  const params = {
    public_id: publicId,
    asset_folder: assetFolderFor(publicId),
    type: "authenticated",
    allowed_formats: allowedFormats.join(","),
    overwrite: "false",
    timestamp: String(Math.round(Date.now() / 1000)),
  }
  return {
    uploadUrl: `https://api.cloudinary.com/v1_1/${cloud_name}/${resourceType}/upload`,
    fields: { ...params, api_key, signature: cloudinary.utils.api_sign_request(params, api_secret) },
  }
}

export type StoredAssetDetails = {
  /** Cloudinary's detected format, e.g. "png", "jpg", "mp4". */
  format: string
  sizeBytes: number
  width: number | null
  height: number | null
  durationSeconds: number | null
}

/** What Cloudinary actually stored, or null when there is nothing at that id.
 * The only trustworthy source for a file the client uploaded itself. Admin
 * API calls are rate-limited per account, so this is one call per upload. */
export async function getPrivateAssetDetails(
  publicId: string,
  resourceType: PrivateResourceType,
): Promise<StoredAssetDetails | null> {
  let result
  try {
    result = await cloudinary.api.resource(publicId, {
      type: "authenticated",
      resource_type: resourceType,
      // Without it a video comes back with no duration.
      media_metadata: true,
    })
  } catch (error) {
    const httpCode =
      (error as { http_code?: number })?.http_code ??
      (error as { error?: { http_code?: number } })?.error?.http_code
    if (httpCode === 404) return null
    throw error
  }
  return {
    format: String(result.format ?? ""),
    sizeBytes: Number(result.bytes),
    width: typeof result.width === "number" ? result.width : null,
    height: typeof result.height === "number" ? result.height : null,
    durationSeconds: typeof result.duration === "number" ? result.duration : null,
  }
}

export async function destroyPrivateAsset(
  publicId: string,
  resourceType: PrivateResourceType,
): Promise<void> {
  try {
    await cloudinary.uploader.destroy(publicId, {
      type: "authenticated",
      resource_type: resourceType,
    })
  } catch (error) {
    // Best-effort — an orphaned Cloudinary asset is harmless (it's never
    // reachable without a fresh signed URL minted from our own DB), so a
    // delete failure here shouldn't block the caller's DB write.
    console.error("[private-media] destroy failed:", error)
  }
}

/**
 * Like destroyPrivateAsset, but tells the caller whether the file is really
 * gone. For erasure (account deletion, the retention cron), where a row deleted
 * over a surviving file leaves personal data nobody can find to delete. Never
 * throws; "not found" counts as gone.
 */
export async function destroyPrivateAssetConfirmed(
  publicId: string,
  resourceType: PrivateResourceType,
): Promise<boolean> {
  try {
    const res = (await cloudinary.uploader.destroy(publicId, {
      type: "authenticated",
      resource_type: resourceType,
    })) as { result?: string }
    if (res.result === "ok" || res.result === "not found") return true
    console.error("[private-media] destroy not confirmed:", publicId, res.result)
    return false
  } catch (error) {
    console.error("[private-media] destroy failed:", error)
    return false
  }
}

/**
 * Delivery transformation, picked per asset kind.
 *
 * Animated GIF is the special case: `fetch_format: "auto"` would let Cloudinary
 * deliver animated WebP (or a video) instead, whose bytes would then be
 * streamed back under the `image/gif` Content-Type we stored — a
 * format/header mismatch. Serving GIFs untransformed keeps the animation and
 * keeps the header honest.
 */
function deliveryTransform(
  resourceType: PrivateResourceType,
  contentType: string | undefined,
  maxWidth: number | null,
): Record<string, unknown> {
  if (resourceType === "video") {
    // No width cap and no fetch_format: a reviewer has to see what will
    // actually play on the panel, and on-the-fly video transformation is slow
    // enough to stall the first preview.
    return { quality: "auto" }
  }
  if (contentType === "image/gif") return {}
  return {
    ...(maxWidth ? { width: maxWidth, crop: "limit" } : {}),
    quality: "auto",
    fetch_format: "auto",
  }
}

/**
 * Mints a fresh signed URL server-side and fetches it immediately — the URL
 * itself never leaves this process. Throws if the fetch fails.
 */
export async function fetchPrivateAsset(
  publicId: string,
  options: {
    resourceType: PrivateResourceType
    /** Stored content type, used only to detect animated GIF. */
    contentType?: string
    /** Cap the delivered width for images. Null delivers full size. */
    maxWidth?: number | null
  },
): Promise<Response> {
  const { resourceType, contentType, maxWidth = 800 } = options

  return fetchSigned(publicId, resourceType, deliveryTransform(resourceType, contentType, maxWidth))
}

/** A JPEG of a picture cut to exactly this size around its middle, for a place that can't show a private file. */
export async function fetchPrivatePicture(publicId: string, size: { width: number; height: number }): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetchSigned(publicId, "image", { ...size, crop: "fill", gravity: "center", background: "white", quality: 85, format: "jpg" })
  return new Uint8Array(await response.arrayBuffer())
}

function signedUrl(publicId: string, resourceType: PrivateResourceType, transform: Record<string, unknown>): string {
  return cloudinary.url(publicId, {
    type: "authenticated",
    resource_type: resourceType,
    sign_url: true,
    secure: true,
    ...transform,
    // The Node SDK's default analytics query param requires resolving its own
    // package version at runtime, which throws "Must supply sdk_semver" under
    // Next.js's bundled/webpack dev runtime — disabling it (a purely cosmetic
    // tracking param, irrelevant for URLs we mint and discard server-side)
    // avoids that crash entirely.
    analytics: false,
  })
}

async function fetchSigned(publicId: string, resourceType: PrivateResourceType, transform: Record<string, unknown>): Promise<Response> {
  const response = await fetch(signedUrl(publicId, resourceType, transform))
  if (!response.ok) {
    throw new Error(`Cloudinary fetch failed: ${response.status}`)
  }
  return response
}
