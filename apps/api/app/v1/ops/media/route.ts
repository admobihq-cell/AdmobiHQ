import type { Prisma } from "@prisma/client"
import { del } from "@vercel/blob"
import { NextResponse } from "next/server"

import { opsPictureCreateSchema } from "@workspace/ops-contracts"

import { jsonError, paginatedResponse, paginationSchema, requireOpsPermissionAccess } from "@/lib/api-utils"
import { auditFromOpsUser } from "@/lib/audit"
import { storePicture, toPictureDtos } from "@/lib/ops-media/pictures"
import { prisma } from "@/lib/prisma"

export async function GET(req: Request) {
  const auth = await requireOpsPermissionAccess("announcements")
  if (auth.error) return auth.error

  const { searchParams } = new URL(req.url)
  const { page, pageSize } = paginationSchema.parse({ page: searchParams.get("page") ?? 1, pageSize: searchParams.get("pageSize") ?? 24 })
  const search = searchParams.get("search")?.trim()

  try {
    const contains = { contains: search, mode: "insensitive" } as const
    const where: Prisma.OpsMediaAssetWhereInput = { archived_at: null, ...(search ? { OR: [{ name: contains }, { alt: contains }] } : {}) }
    const [rows, total] = await Promise.all([
      prisma.opsMediaAsset.findMany({ where, orderBy: [{ created_at: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize }),
      prisma.opsMediaAsset.count({ where }),
    ])
    return NextResponse.json(paginatedResponse(await toPictureDtos(rows), total, page, pageSize))
  } catch (error) {
    console.error("[ops/media GET]", error)
    return jsonError("Failed to load the pictures", 500)
  }
}

/** Multipart: `file`, `name` and `alt`. */
export async function POST(req: Request) {
  const auth = await requireOpsPermissionAccess("announcements")
  if (auth.error) return auth.error

  const form = await req.formData().catch(() => null)
  // Before the upload, so a missing description never leaves a file behind.
  const words = opsPictureCreateSchema.safeParse({ name: form?.get("name"), alt: form?.get("alt") })
  if (!words.success) return jsonError(words.error.issues[0]?.message ?? "Validation failed", 400, words.error.flatten())

  try {
    const stored = await storePicture(form, "ops-pictures")
    if ("error" in stored) return jsonError(stored.error, 400)
    const row = await prisma.opsMediaAsset.create({ data: { ...words.data, ...stored, created_by_email: auth.access.email } }).catch(async (error) => {
      await del(stored.url).catch(() => undefined)
      throw error
    })
    await auditFromOpsUser(auth.access, { action: "create", entity_type: "ops_media_asset", entity_id: row.id, summary: `Added the picture "${row.name}" to the library` })
    return NextResponse.json((await toPictureDtos([row]))[0], { status: 201 })
  } catch (error) {
    console.error("[ops/media POST]", error)
    return jsonError("Try again in a moment.", 500)
  }
}
