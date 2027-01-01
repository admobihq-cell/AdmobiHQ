import { Prisma } from "@prisma/client"
import { NextResponse } from "next/server"

import {
  campaignCreativeAttachSchema,
  campaignCreativeSlotSchema,
  type CampaignFormat,
} from "@workspace/ops-contracts"

import { auditFromCustomerUser } from "@/lib/audit"
import { jsonError, parseId, requireCustomerPermissionAccess } from "@/lib/api-utils"
import {
  attachDirectUpload,
  attachNewFile,
  checkAgainstFormat,
  formatMismatch,
  validationError,
} from "@/lib/campaigns/attach-creative"
import { MAX_CREATIVES_PER_CAMPAIGN } from "@/lib/campaigns/campaign-creative-storage"
import { toCampaignCreativeDto } from "@/lib/campaigns/campaign-dto"
import {
  assetShape,
  CAMPAIGN_LOCKED,
  EDITABLE_STATUSES,
  getOwnedCampaign,
  videoTooLong,
  whileEditable,
  type CampaignWithCreatives,
} from "@/lib/campaigns/campaign-store"
import { getOwnedMediaAsset, storeCreativeFile } from "@/lib/campaigns/media-asset-store"

type Params = { params: Promise<{ id: string }> }
type Actor = { userId: string; orgId: number }

const asCustomer = (actor: Actor) => ({
  ...actor,
  audit: (event: Parameters<typeof auditFromCustomerUser>[1]) => auditFromCustomerUser(actor.userId, event),
})

/**
 * Three ways to add creative to a campaign, one endpoint:
 *  - JSON `{ mediaAssetId }`: attach a file already in the library
 *  - JSON `{ uploadId, resourceType, filename }`: a new file the client
 *    uploaded with a ticket from POST /v1/customer/media/uploads
 *  - multipart `file`: the file itself, for app builds that predate tickets.
 *    Vercel refuses anything over 4.5MB before this route runs.
 * A new file also lands in the Media Library. Every file is checked against
 * this campaign's panel before it is attached.
 */
export async function POST(req: Request, { params }: Params) {
  const auth = await requireCustomerPermissionAccess("creatives:write")
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid id", 400)

  const campaign = await getOwnedCampaign(auth.access.orgId, id)
  if (!campaign) return jsonError("Not found", 404)
  if (!EDITABLE_STATUSES.has(campaign.status)) {
    return jsonError(`Creative can't be changed while status is "${campaign.status}"`, 409)
  }
  if (campaign.creatives.length >= MAX_CREATIVES_PER_CAMPAIGN) {
    return jsonError(`A campaign can hold at most ${MAX_CREATIVES_PER_CAMPAIGN} creatives`, 400)
  }

  const isJson = req.headers.get("content-type")?.includes("application/json") ?? false
  if (!isJson) return uploadInline(req, campaign, auth.access)

  const body: unknown = await req.json().catch(() => undefined)
  if (body === undefined) return jsonError("Invalid JSON", 400)
  return typeof body === "object" && body !== null && "uploadId" in body
    ? attachDirectUpload(body, campaign, asCustomer(auth.access))
    : attachFromLibrary(body, campaign, auth.access)
}

async function attachFromLibrary(body: unknown, campaign: CampaignWithCreatives, actor: Actor) {
  const parsed = campaignCreativeAttachSchema.safeParse(body)
  if (!parsed.success) return validationError(parsed.error)

  const asset = await getOwnedMediaAsset(actor.orgId, parsed.data.mediaAssetId)
  if (!asset) return jsonError("That file isn't in your Media Manager", 404)

  const format = campaign.format as CampaignFormat
  const check = checkAgainstFormat(format, asset.width, asset.height)
  if (!check.ok) return formatMismatch(format, check.message)
  const tooLong = videoTooLong(campaign, assetShape(asset))
  if (tooLong) return jsonError(tooLong, 400)

  let created
  try {
    created = await whileEditable(campaign.id, (tx) =>
      tx.campaignCreative.create({
        data: { campaign_id: campaign.id, media_asset_id: asset.id, slot: parsed.data.slot },
        include: { media_asset: true },
      }),
    )
  } catch (error) {
    // The unique index on (campaign, file, slot) is what stops a double click
    // from attaching the same file twice.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return jsonError("That file is already on this campaign", 409)
    }
    throw error
  }
  if (!created) return jsonError(CAMPAIGN_LOCKED, 409)

  await auditFromCustomerUser(actor.userId, {
    action: "create",
    entity_type: "campaign_creative",
    entity_id: created.id,
    summary: `Campaign #${campaign.id} creative attached from library ("${asset.name}")`,
  })

  return NextResponse.json(
    { ...toCampaignCreativeDto(created), warning: check.level === "warn" ? check.message : null },
    { status: 201 },
  )
}

async function uploadInline(req: Request, campaign: CampaignWithCreatives, actor: Actor) {
  const form = await req.formData().catch(() => null)
  const file = form?.get("file")
  if (!(file instanceof File)) return jsonError("Missing file", 400)

  const slotParsed = campaignCreativeSlotSchema.safeParse(form?.get("slot") ?? "all")
  if (!slotParsed.success) return jsonError("Invalid slot", 400)

  const result = await storeCreativeFile(actor.orgId, file)
  if (result.error) return result.error
  return attachNewFile(campaign, asCustomer(actor), {
    stored: result.stored,
    filename: file.name,
    slot: slotParsed.data,
  })
}
