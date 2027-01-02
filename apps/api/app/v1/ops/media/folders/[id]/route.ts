import { Prisma } from "@prisma/client"
import { NextResponse } from "next/server"

import { OPS_MEDIA_PERMISSIONS, mediaFolderNameSchema } from "@workspace/ops-contracts"

import { jsonError, parseId, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { auditFromOpsUser } from "@/lib/audit"
import { prisma } from "@/lib/prisma"

type Params = { params: Promise<{ id: string }> }

export async function PATCH(req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess(OPS_MEDIA_PERMISSIONS)
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid folder id", 400)
  const parsed = await parseJsonBody(req, mediaFolderNameSchema)
  if ("error" in parsed) return parsed.error
  const { name } = parsed.data

  const folder = await prisma.opsMediaFolder.findUnique({ where: { id } })
  if (!folder) return jsonError("Folder not found", 404)
  try {
    await prisma.opsMediaFolder.update({ where: { id }, data: { name } })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return jsonError(`There is already a folder called "${name}"`, 409)
    throw error
  }
  await auditFromOpsUser(auth.access, { action: "update", entity_type: "ops_media_folder", entity_id: id, summary: `Media Manager folder "${folder.name}" renamed to "${name}"` })
  return NextResponse.json({ id, name })
}

/** The folder goes; its files stay, out of any folder. */
export async function DELETE(_req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess(OPS_MEDIA_PERMISSIONS)
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid folder id", 400)
  const folder = await prisma.opsMediaFolder.findUnique({ where: { id } })
  if (!folder || (await prisma.opsMediaFolder.deleteMany({ where: { id } })).count === 0) return jsonError("Folder not found", 404)

  await auditFromOpsUser(auth.access, { action: "delete", entity_type: "ops_media_folder", entity_id: id, summary: `Media Manager folder "${folder.name}" deleted` })
  return NextResponse.json({ success: true })
}
