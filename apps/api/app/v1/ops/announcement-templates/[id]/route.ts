import { Prisma } from "@prisma/client"
import { NextResponse } from "next/server"

import { announcementTemplateUpdateSchema } from "@workspace/ops-contracts"

import { auditFromOpsUser } from "@/lib/audit"
import { jsonError, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { toTemplateDto } from "@/lib/push/announcement-templates"
import { prisma } from "@/lib/prisma"

type Params = { params: Promise<{ id: string }> }

async function parseId(params: Params["params"]): Promise<number | null> {
  const { id } = await params
  return /^\d+$/.test(id) ? Number(id) : null
}

export async function PATCH(req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("announcements")
  if (auth.error) return auth.error

  const id = await parseId(params)
  if (id === null) return jsonError("Invalid template id", 400)

  const parsed = await parseJsonBody(req, announcementTemplateUpdateSchema)
  if ("error" in parsed) return parsed.error

  try {
    const row = await prisma.announcementTemplate.update({
      where: { id },
      data: { ...parsed.data, updated_by_email: auth.access.email },
    })
    await auditFromOpsUser(auth.access, {
      action: "update",
      entity_type: "announcement",
      entity_id: row.id,
      summary: `Edited announcement template "${row.name}"`,
    })
    return NextResponse.json(toTemplateDto(row))
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      return jsonError("Template not found", 404)
    }
    console.error("[ops/announcement-templates PATCH]", error)
    return jsonError("Failed to update template", 500)
  }
}

/** Archives rather than deletes, so a past send can still name the template it started from. */
export async function DELETE(_req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("announcements")
  if (auth.error) return auth.error

  const id = await parseId(params)
  if (id === null) return jsonError("Invalid template id", 400)

  try {
    const existing = await prisma.announcementTemplate.findUnique({ where: { id } })
    if (!existing) return jsonError("Template not found", 404)
    if (!existing.archived_at) {
      await prisma.announcementTemplate.update({
        where: { id },
        data: { archived_at: new Date(), updated_by_email: auth.access.email },
      })
      await auditFromOpsUser(auth.access, {
        action: "delete",
        entity_type: "announcement",
        entity_id: id,
        summary: `Archived announcement template "${existing.name}"`,
      })
    }
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("[ops/announcement-templates DELETE]", error)
    return jsonError("Failed to archive template", 500)
  }
}
