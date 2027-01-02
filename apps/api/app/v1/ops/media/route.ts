import { Prisma } from "@prisma/client"
import { NextResponse } from "next/server"

import { OPS_MEDIA_PERMISSIONS, mediaAssetRegisterSchema } from "@workspace/ops-contracts"

import { jsonError, paginatedResponse, paginationSchema, parseId, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { auditFromOpsUser } from "@/lib/audit"
import { claimDirectUpload, defaultAssetName } from "@/lib/campaigns/media-asset-store"
import { toOpsMediaDtos, usageFilter } from "@/lib/ops-media/media-store"
import { prisma } from "@/lib/prisma"
import { destroyPrivateAsset } from "@/lib/storage/private-media"

/** The id settles ties, so paging stays stable. */
function orderByFor(sort: string | null): Prisma.OpsMediaAssetOrderByWithRelationInput[] {
  if (sort === "name") return [{ name: "asc" }, { id: "desc" }]
  if (sort === "size") return [{ size_bytes: "desc" }, { id: "desc" }]
  return [{ created_at: "desc" }, { id: "desc" }]
}

/** The same filters as an advertiser's library, GET /v1/customer/media. */
export async function GET(req: Request) {
  const auth = await requireOpsPermissionAccess(OPS_MEDIA_PERMISSIONS)
  if (auth.error) return auth.error
  const { userId } = auth.access

  const { searchParams } = new URL(req.url)
  const { page, pageSize } = paginationSchema.parse({ page: searchParams.get("page") ?? 1, pageSize: searchParams.get("pageSize") ?? 24 })
  const search = searchParams.get("search")?.trim()
  const type = searchParams.get("type")
  const usage = searchParams.get("usage")
  const folderId = parseId(searchParams.get("folder") ?? "")

  try {
    const contains = { contains: search, mode: "insensitive" } as const
    const where: Prisma.OpsMediaAssetWhereInput = {
      archived_at: null,
      AND: [
        search ? { OR: [{ name: contains }, { alt: contains }] } : {},
        usage === "used" || usage === "unused" ? await usageFilter(usage) : {},
      ],
      ...(type === "image" || type === "video" ? { resource_type: type } : {}),
      ...(folderId ? { folder_id: folderId } : {}),
      ...(searchParams.get("starred") === "true" ? { stars: { some: { clerk_user_id: userId } } } : {}),
    }
    const [rows, total] = await Promise.all([
      prisma.opsMediaAsset.findMany({ where, orderBy: orderByFor(searchParams.get("sort")), skip: (page - 1) * pageSize, take: pageSize }),
      prisma.opsMediaAsset.count({ where }),
    ])
    return NextResponse.json(paginatedResponse(await toOpsMediaDtos(rows, userId), total, page, pageSize))
  } catch (error) {
    console.error("[ops/media GET]", error)
    return jsonError("Failed to load the files", 500)
  }
}

/** Saves a file that was uploaded with a ticket from POST /v1/ops/media/uploads. */
export async function POST(req: Request) {
  const auth = await requireOpsPermissionAccess(OPS_MEDIA_PERMISSIONS)
  if (auth.error) return auth.error
  const { access } = auth

  const parsed = await parseJsonBody(req, mediaAssetRegisterSchema)
  if ("error" in parsed) return parsed.error
  const { folderId = null, ...upload } = parsed.data

  const result = await claimDirectUpload("ops", upload)
  if (result.error) return result.error
  const { resourceType, uploaded } = result.stored

  try {
    const row = await prisma.opsMediaAsset.create({
      data: {
        name: defaultAssetName(upload.filename),
        folder_id: folderId,
        cloudinary_public_id: uploaded.publicId,
        resource_type: resourceType,
        content_type: uploaded.contentType,
        size_bytes: uploaded.sizeBytes,
        width: uploaded.width,
        height: uploaded.height,
        duration_seconds: uploaded.durationSeconds,
        original_filename: upload.filename || null,
        created_by_email: access.email,
      },
    })
    await auditFromOpsUser(access, { action: "create", entity_type: "ops_media_asset", entity_id: row.id, summary: `Added "${row.name}" to the Media Manager` })
    return NextResponse.json((await toOpsMediaDtos([row], access.userId))[0], { status: 201 })
  } catch (error) {
    const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : null
    if (code === "P2002") return jsonError("That upload is already saved", 409)
    const saved = await prisma.opsMediaAsset.findUnique({ where: { cloudinary_public_id: uploaded.publicId }, select: { id: true } }).catch(() => undefined)
    if (saved === null) await destroyPrivateAsset(uploaded.publicId, resourceType)
    if (code === "P2003") return jsonError("That folder doesn't exist", 404)
    console.error("[ops/media POST]", error)
    return jsonError("Try again in a moment.", 500)
  }
}
