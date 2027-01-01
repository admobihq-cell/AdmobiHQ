import { NextResponse } from "next/server"

import { opsPictureUpdateSchema } from "@workspace/ops-contracts"

import { jsonError, parseId, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { auditFromOpsUser } from "@/lib/audit"
import { toPictureDtos } from "@/lib/ops-media/pictures"
import { prisma } from "@/lib/prisma"

type Params = { params: Promise<{ id: string }> }

/** Renames a picture, or changes its description. */
export async function PATCH(req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("announcements")
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid picture id", 400)
  const parsed = await parseJsonBody(req, opsPictureUpdateSchema)
  if ("error" in parsed) return parsed.error

  try {
    const before = await prisma.opsMediaAsset.findFirst({ where: { id, archived_at: null } })
    if (!before) return jsonError("Picture not found", 404)
    const [row] = await prisma.$transaction([
      prisma.opsMediaAsset.update({ where: { id }, data: parsed.data }),
      // A greeting keeps its own copy of the description until it goes.
      ...(parsed.data.alt ? [prisma.holidayGreeting.updateMany({ where: { image_url: before.url, status: "planned" }, data: { image_alt: parsed.data.alt } })] : []),
    ])
    await auditFromOpsUser(auth.access, {
      action: "update",
      entity_type: "ops_media_asset",
      entity_id: id,
      summary: `Changed the picture "${before.name}"`,
      metadata: { before: { name: before.name, alt: before.alt }, after: { name: row.name, alt: row.alt } },
    })
    return NextResponse.json((await toPictureDtos([row]))[0])
  } catch (error) {
    console.error("[ops/media PATCH]", error)
    return jsonError("Failed to save the picture", 500)
  }
}

/** Takes it out of the library. The file stays, because messages already sent show it. */
export async function DELETE(_req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("announcements")
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (!id) return jsonError("Invalid picture id", 400)

  try {
    const { count } = await prisma.opsMediaAsset.updateMany({ where: { id, archived_at: null }, data: { archived_at: new Date(), archived_by_email: auth.access.email } })
    if (count === 0) return jsonError("Picture not found", 404)
    const row = await prisma.opsMediaAsset.findUniqueOrThrow({ where: { id } })
    await auditFromOpsUser(auth.access, { action: "delete", entity_type: "ops_media_asset", entity_id: id, summary: `Removed the picture "${row.name}" from the library` })
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error("[ops/media DELETE]", error)
    return jsonError("Failed to remove the picture", 500)
  }
}
