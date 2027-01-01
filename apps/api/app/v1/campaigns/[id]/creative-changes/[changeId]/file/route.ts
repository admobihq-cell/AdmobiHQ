import { jsonError, parseId, requireOpsPermissionAccess } from "@/lib/api-utils"
import { fetchCampaignCreative } from "@/lib/campaigns/campaign-creative-storage"
import type { PrivateResourceType } from "@/lib/storage/private-media"
import { prisma } from "@/lib/prisma"

type Params = { params: Promise<{ id: string; changeId: string }> }

/** The new artwork of an open change, streamed like a campaign's own creative. 404 once the change is closed. */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const { id: rawId, changeId: rawChangeId } = await params
  const campaignId = parseId(rawId)
  const changeId = parseId(rawChangeId)
  if (!campaignId || !changeId) return jsonError("Invalid id", 400)

  const change = await prisma.campaignCreativeChange.findFirst({
    where: { id: changeId, campaign_id: campaignId },
    include: { media_asset: true },
  })
  const file = change?.media_asset
  if (!file) return jsonError("Not found", 404)

  let upstream: Response
  try {
    upstream = await fetchCampaignCreative(file.cloudinary_public_id, file.resource_type as PrivateResourceType, file.content_type)
  } catch (error) {
    console.error("[ops creative change file]", error)
    return jsonError("Failed to load creative", 502)
  }
  return new Response(upstream.body, {
    status: 200,
    // A change never gets another file, so caching it by its id is safe.
    headers: { "Content-Type": file.content_type, "Cache-Control": "private, max-age=300", "Content-Disposition": "inline" },
  })
}
