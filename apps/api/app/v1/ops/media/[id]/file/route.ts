import { OPS_MEDIA_PERMISSIONS } from "@workspace/ops-contracts"

import { jsonError, parseId, requireOpsPermissionAccess } from "@/lib/api-utils"
import { fetchCampaignCreative } from "@/lib/campaigns/campaign-creative-storage"
import { findOpsMedia } from "@/lib/ops-media/media-store"
import type { PrivateResourceType } from "@/lib/storage/private-media"

type Params = { params: Promise<{ id: string }> }

/** Streams a file, so no storage address ever reaches the browser. */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess(OPS_MEDIA_PERMISSIONS)
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid file id", 400)
  const file = await findOpsMedia(id)
  if (!file) return jsonError("File not found", 404)

  try {
    // A picture from before the Media Manager has only its public copy. We wrote that address ourselves.
    const upstream = file.cloudinary_public_id
      ? await fetchCampaignCreative(file.cloudinary_public_id, file.resource_type as PrivateResourceType, file.content_type)
      : await fetch(file.url!)
    if (!upstream.ok) throw new Error(`Storage answered ${upstream.status}`)
    return new Response(upstream.body, {
      headers: { "Content-Type": file.content_type, "Cache-Control": "private, max-age=300", "Content-Disposition": "inline" },
    })
  } catch (error) {
    console.error("[ops/media file]", error)
    return jsonError("Failed to load file", 502)
  }
}
