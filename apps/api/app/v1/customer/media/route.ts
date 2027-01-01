import type { Prisma } from "@prisma/client"
import { NextResponse } from "next/server"

import {
  mediaAssetRegisterSchema,
  paginatedResponse,
  paginationSchema,
} from "@workspace/ops-contracts"

import { auditFromCustomerUser } from "@/lib/audit"
import {
  jsonError,
  parseId,
  parseJsonBody,
  requireCustomerPermissionAccess,
} from "@/lib/api-utils"
import { resolveCustomerIdentities } from "@/lib/advertiser/advertiser-org"
import {
  MEDIA_ASSET_INCLUDE,
  claimDirectUpload,
  getOwnedMediaFolder,
  mediaAssetCreateData,
  storeCreativeFile,
  toMediaAssetDto,
  type StoredCreativeFile,
} from "@/lib/campaigns/media-asset-store"
import { OPEN_CHANGE } from "@/lib/campaigns/campaign-store"
import { prisma } from "@/lib/prisma"

/** Newest first unless asked otherwise. The id tiebreak keeps paging stable
 * when two rows share a name, a size or a timestamp. */
function orderByFor(sort: string | null): Prisma.MediaAssetOrderByWithRelationInput[] {
  if (sort === "name") return [{ name: "asc" }, { id: "desc" }]
  if (sort === "size") return [{ size_bytes: "desc" }, { id: "desc" }]
  return [{ created_at: "desc" }, { id: "desc" }]
}

export async function GET(req: Request) {
  const auth = await requireCustomerPermissionAccess("media:read", { allow: "suspended_org" })
  if (auth.error) return auth.error

  const { searchParams } = new URL(req.url)
  const { page, pageSize } = paginationSchema.parse({
    page: searchParams.get("page") ?? 1,
    pageSize: searchParams.get("pageSize") ?? 24,
  })

  const search = searchParams.get("search")?.trim() || undefined
  const type = searchParams.get("type")
  const usage = searchParams.get("usage")
  const folderId = parseId(searchParams.get("folder") ?? "")
  const userId = auth.access.userId

  const where: Prisma.MediaAssetWhereInput = {
    org_id: auth.access.orgId,
    ...(search ? { name: { contains: search, mode: "insensitive" } } : {}),
    ...(type === "image" || type === "video" ? { resource_type: type } : {}),
    ...(usage === "used"
      ? { OR: [{ attachments: { some: {} } }, { creativeChanges: { some: OPEN_CHANGE } }] }
      : usage === "unused"
        ? { attachments: { none: {} }, creativeChanges: { none: OPEN_CHANGE } }
        : {}),
    ...(folderId ? { folder_id: folderId } : {}),
    ...(searchParams.get("starred") === "true"
      ? { stars: { some: { clerk_user_id: userId } } }
      : {}),
  }

  const [rows, total] = await Promise.all([
    prisma.mediaAsset.findMany({
      where,
      orderBy: orderByFor(searchParams.get("sort")),
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: MEDIA_ASSET_INCLUDE,
    }),
    prisma.mediaAsset.count({ where }),
  ])

  // One batched Clerk lookup for the page, same as the campaigns list.
  const [uploaders, stars] = await Promise.all([
    resolveCustomerIdentities(rows.map((r) => r.created_by_clerk_user_id).filter((v): v is string => !!v), { orgId: auth.access.orgId }),
    prisma.mediaAssetStar.findMany({
      where: { clerk_user_id: userId, media_asset_id: { in: rows.map((r) => r.id) } },
      select: { media_asset_id: true },
    }),
  ])
  const starredIds = new Set(stars.map((star) => star.media_asset_id))
  const items = rows.map((row) => {
    const uploader = row.created_by_clerk_user_id ? uploaders.get(row.created_by_clerk_user_id) : undefined
    return toMediaAssetDto(row, {
      createdByName: uploader?.name ?? uploader?.email ?? row.uploaded_by_label,
      starred: starredIds.has(row.id),
    })
  })

  return NextResponse.json(paginatedResponse(items, total, page, pageSize))
}

type Actor = { userId: string; orgId: number }

/** Adds a file to the library. There is no campaign here, so there is no
 * panel to judge the file against — a 4:3 image is as "ready" as a 3:1 one.
 * Fit is checked when the file is attached to a campaign.
 *  - JSON `{ uploadId, resourceType, filename, folderId }`: registers a file
 *    the client uploaded with a ticket from POST /v1/customer/media/uploads
 *  - multipart `file`: the file itself, for app builds that predate tickets.
 *    Vercel refuses anything over 4.5MB before this route runs. */
export async function POST(req: Request) {
  const auth = await requireCustomerPermissionAccess("media:write")
  if (auth.error) return auth.error

  const isJson = req.headers.get("content-type")?.includes("application/json") ?? false
  return isJson ? registerDirectUpload(req, auth.access) : uploadFile(req, auth.access)
}

/** Checked before anything is stored, so a bad folder never leaves a file behind. */
async function folderMissing(orgId: number, folderId: number | null) {
  return folderId != null && !(await getOwnedMediaFolder(orgId, folderId))
}

async function registerDirectUpload(req: Request, actor: Actor) {
  const parsed = await parseJsonBody(req, mediaAssetRegisterSchema)
  if ("error" in parsed) return parsed.error
  const { folderId = null, ...upload } = parsed.data
  if (await folderMissing(actor.orgId, folderId)) return jsonError("That folder doesn't exist", 404)

  const result = await claimDirectUpload(actor.orgId, upload)
  if (result.error) return result.error
  return saveToLibrary(actor, { filename: upload.filename, stored: result.stored, folderId })
}

async function uploadFile(req: Request, actor: Actor) {
  const form = await req.formData().catch(() => null)
  const file = form?.get("file")
  if (!(file instanceof File)) return jsonError("Missing file", 400)

  const rawFolderId = form?.get("folderId")
  const folderId = typeof rawFolderId === "string" ? parseId(rawFolderId) : null
  if (typeof rawFolderId === "string" && !folderId) return jsonError("That folder doesn't exist", 404)
  if (await folderMissing(actor.orgId, folderId)) return jsonError("That folder doesn't exist", 404)

  const result = await storeCreativeFile(actor.orgId, file)
  if (result.error) return result.error
  return saveToLibrary(actor, { filename: file.name, stored: result.stored, folderId })
}

async function saveToLibrary(
  actor: Actor,
  input: { filename: string | undefined; stored: StoredCreativeFile; folderId: number | null },
) {
  const created = await prisma.mediaAsset.create({
    data: mediaAssetCreateData({ orgId: actor.orgId, userId: actor.userId, ...input }),
    include: MEDIA_ASSET_INCLUDE,
  })

  await auditFromCustomerUser(actor.userId, {
    action: "create",
    entity_type: "media_asset",
    entity_id: created.id,
    summary: `Media "${created.name}" uploaded (${created.resource_type})`,
  })

  return NextResponse.json(toMediaAssetDto(created), { status: 201 })
}
