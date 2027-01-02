import { NextResponse } from "next/server"

import { OPS_MEDIA_PERMISSIONS } from "@workspace/ops-contracts"

import { jsonError, parseId, requireOpsPermissionAccess } from "@/lib/api-utils"
import { findOpsMedia } from "@/lib/ops-media/media-store"
import { prisma } from "@/lib/prisma"

type Params = { params: Promise<{ id: string }> }

/** Your own star. Both verbs are safe to repeat. */
export async function PUT(_req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess(OPS_MEDIA_PERMISSIONS)
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid file id", 400)
  if (!(await findOpsMedia(id))) return jsonError("File not found", 404)

  await prisma.opsMediaStar.createMany({ data: [{ ops_media_asset_id: id, clerk_user_id: auth.access.userId }], skipDuplicates: true })
  return NextResponse.json({ starred: true })
}

export async function DELETE(_req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess(OPS_MEDIA_PERMISSIONS)
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid file id", 400)
  if (!(await findOpsMedia(id))) return jsonError("File not found", 404)

  await prisma.opsMediaStar.deleteMany({ where: { ops_media_asset_id: id, clerk_user_id: auth.access.userId } })
  return NextResponse.json({ starred: false })
}
