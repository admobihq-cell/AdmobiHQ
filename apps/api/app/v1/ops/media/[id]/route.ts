import { Prisma } from "@prisma/client"
import { NextResponse } from "next/server"

import { OPS_MEDIA_PERMISSIONS, opsMediaUpdateSchema } from "@workspace/ops-contracts"

import { jsonError, parseId, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { auditFromOpsUser } from "@/lib/audit"
import { deleteOpsMedia, findOpsMedia, toOpsMediaDtos } from "@/lib/ops-media/media-store"
import { prisma } from "@/lib/prisma"

type Params = { params: Promise<{ id: string }> }

/** Renames a file, describes it or moves it. */
export async function PATCH(req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess(OPS_MEDIA_PERMISSIONS)
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid file id", 400)
  const parsed = await parseJsonBody(req, opsMediaUpdateSchema)
  if ("error" in parsed) return parsed.error
  const { folderId, ...words } = parsed.data

  try {
    const before = await findOpsMedia(id)
    if (!before) return jsonError("File not found", 404)
    const row = await prisma.$transaction(async (tx) => {
      const saved = await tx.opsMediaAsset.update({ where: { id }, data: { ...words, folder_id: folderId } })
      // A greeting keeps its own copy of the description until it goes.
      if (words.alt && saved.url) await tx.holidayGreeting.updateMany({ where: { image_url: saved.url, status: "planned" }, data: { image_alt: words.alt } })
      return saved
    })
    await auditFromOpsUser(auth.access, {
      action: "update",
      entity_type: "ops_media_asset",
      entity_id: id,
      summary: words.name === undefined && words.alt === undefined ? `Moved "${before.name}" in the Media Manager` : `Changed "${before.name}" in the Media Manager`,
      metadata: { before: { name: before.name, alt: before.alt, folder_id: before.folder_id }, after: { name: row.name, alt: row.alt, folder_id: row.folder_id } },
    })
    return NextResponse.json((await toOpsMediaDtos([row], auth.access.userId))[0])
  } catch (error) {
    const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : null
    if (code === "P2003") return jsonError("That folder doesn't exist", 404)
    if (code === "P2025") return jsonError("File not found", 404)
    console.error("[ops/media PATCH]", error)
    return jsonError("Failed to save the file", 500)
  }
}

/** Gone for everyone on the team. Messages keep their public copy, bookings their own. */
export async function DELETE(_req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess(OPS_MEDIA_PERMISSIONS)
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid file id", 400)

  try {
    const file = await findOpsMedia(id)
    if (!file || !(await deleteOpsMedia(file, auth.access.email))) return jsonError("File not found", 404)
    await auditFromOpsUser(auth.access, { action: "delete", entity_type: "ops_media_asset", entity_id: id, summary: `Deleted "${file.name}" from the Media Manager` })
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("[ops/media DELETE]", error)
    return jsonError("Failed to delete the file", 500)
  }
}
