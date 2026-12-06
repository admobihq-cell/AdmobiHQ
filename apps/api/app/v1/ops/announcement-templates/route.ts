import { Prisma } from "@prisma/client"
import { NextResponse } from "next/server"

import { announcementTemplateCreateSchema } from "@workspace/ops-contracts"

import { auditFromOpsUser } from "@/lib/audit"
import { jsonError, parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { toTemplateDto } from "@/lib/push/announcement-templates"
import { prisma } from "@/lib/prisma"

export async function GET(req: Request) {
  const auth = await requireOpsPermissionAccess("announcements")
  if (auth.error) return auth.error

  const includeArchived = new URL(req.url).searchParams.get("includeArchived") === "1"
  try {
    const rows = await prisma.announcementTemplate.findMany({
      where: includeArchived ? {} : { archived_at: null },
      orderBy: { name: "asc" },
    })
    return NextResponse.json({ items: rows.map(toTemplateDto) })
  } catch (error) {
    console.error("[ops/announcement-templates GET]", error)
    return jsonError("Failed to load templates", 500)
  }
}

export async function POST(req: Request) {
  const auth = await requireOpsPermissionAccess("announcements")
  if (auth.error) return auth.error

  const parsed = await parseJsonBody(req, announcementTemplateCreateSchema)
  if ("error" in parsed) return parsed.error

  try {
    const row = await prisma.announcementTemplate.create({
      data: {
        ...parsed.data,
        created_by_email: auth.access.email,
        updated_by_email: auth.access.email,
      },
    })
    await auditFromOpsUser(auth.access, {
      action: "create",
      entity_type: "announcement",
      entity_id: row.id,
      summary: `Created announcement template "${row.name}"`,
    })
    return NextResponse.json(toTemplateDto(row), { status: 201 })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return jsonError("A template with that key already exists.", 409)
    }
    console.error("[ops/announcement-templates POST]", error)
    return jsonError("Failed to create template", 500)
  }
}
