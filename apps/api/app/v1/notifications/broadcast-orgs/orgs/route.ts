import { NextResponse } from "next/server"

import { jsonError, requireOpsPermissionAccess } from "@/lib/api-utils"
import { prisma } from "@/lib/prisma"

const LIMIT = 20

/** Organizations for the composer's picker: by name search, or by id to name a pre-filled selection. */
export async function GET(req: Request) {
  const auth = await requireOpsPermissionAccess("announcements")
  if (auth.error) return auth.error

  const { searchParams } = new URL(req.url)
  const ids = (searchParams.get("ids") ?? "")
    .split(",")
    .filter((part) => /^\d+$/.test(part.trim()))
    .map(Number)
  const q = searchParams.get("q")?.trim()

  try {
    const items = await prisma.advertiserOrg.findMany({
      // Retired orgs have no members left to notify.
      where: ids.length > 0 ? { id: { in: ids } } : { deleted_at: null, ...(q ? { name: { contains: q, mode: "insensitive" } } : {}) },
      orderBy: { name: "asc" },
      take: ids.length > 0 ? ids.length : LIMIT,
      select: { id: true, name: true },
    })
    return NextResponse.json({ items })
  } catch (error) {
    console.error("[notifications/broadcast-orgs/orgs]", error)
    return jsonError("Failed to load organizations", 500)
  }
}
