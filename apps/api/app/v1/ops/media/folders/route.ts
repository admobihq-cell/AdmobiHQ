import { Prisma } from "@prisma/client"
import { NextResponse } from "next/server"

import { OPS_MEDIA_PERMISSIONS, mediaFolderNameSchema, type MediaFolderDto } from "@workspace/ops-contracts"

import { jsonError, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { auditFromOpsUser } from "@/lib/audit"
import { prisma } from "@/lib/prisma"

export async function GET() {
  const auth = await requireOpsPermissionAccess(OPS_MEDIA_PERMISSIONS)
  if (auth.error) return auth.error

  const [folders, totals] = await Promise.all([
    prisma.opsMediaFolder.findMany({ orderBy: { name: "asc" } }),
    prisma.opsMediaAsset.groupBy({
      by: ["folder_id"],
      where: { archived_at: null, folder_id: { not: null } },
      _count: { _all: true },
      _sum: { size_bytes: true },
      _max: { updated_at: true },
    }),
  ])
  const byFolder = new Map(totals.map((total) => [total.folder_id, total]))
  return NextResponse.json(
    folders.map((folder): MediaFolderDto => {
      const total = byFolder.get(folder.id)
      const lastFile = total?._max.updated_at
      return {
        id: folder.id,
        name: folder.name,
        file_count: total?._count._all ?? 0,
        size_bytes: total?._sum.size_bytes ?? 0,
        updated_at: (lastFile && lastFile > folder.updated_at ? lastFile : folder.updated_at).toISOString(),
      }
    }),
  )
}

export async function POST(req: Request) {
  const auth = await requireOpsPermissionAccess(OPS_MEDIA_PERMISSIONS)
  if (auth.error) return auth.error

  const parsed = await parseJsonBody(req, mediaFolderNameSchema)
  if ("error" in parsed) return parsed.error
  const { name } = parsed.data

  try {
    const folder = await prisma.opsMediaFolder.create({ data: { name, created_by_email: auth.access.email } })
    await auditFromOpsUser(auth.access, { action: "create", entity_type: "ops_media_folder", entity_id: folder.id, summary: `Media Manager folder "${name}" created` })
    const dto: MediaFolderDto = { id: folder.id, name, file_count: 0, size_bytes: 0, updated_at: folder.updated_at.toISOString() }
    return NextResponse.json(dto, { status: 201 })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return jsonError(`There is already a folder called "${name}"`, 409)
    throw error
  }
}
