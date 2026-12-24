import { NextResponse } from "next/server"

import { paginatedResponse, paginationSchema } from "@workspace/ops-contracts"

import { requireOpsPermissionAccess } from "@/lib/api-utils"
import { toCampaignListItemDto } from "@/lib/campaigns/campaign-dto"
import { DEFAULT_LIST_STATUSES } from "@/lib/campaigns/campaign-store"
import { prisma } from "@/lib/prisma"

export async function GET(req: Request) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const { searchParams } = new URL(req.url)
  const { page, pageSize } = paginationSchema.parse({
    page: searchParams.get("page") ?? 1,
    pageSize: searchParams.get("pageSize") ?? 20,
  })
  const status = searchParams.get("status") ?? undefined
  const search = searchParams.get("search")?.trim() || undefined

  const where = {
    ...(status ? { status } : { status: { in: DEFAULT_LIST_STATUSES } }),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" as const } },
            { contact_email: { contains: search, mode: "insensitive" as const } },
            { market: { contains: search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  }

  const [rows, total] = await Promise.all([
    prisma.campaign.findMany({
      where,
      // The review queue asks for the longest wait first.
      orderBy: searchParams.get("sort") === "oldest" ? { submitted_at: "asc" } : { created_at: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { _count: { select: { creatives: true } }, org: { select: { name: true, deleted_at: true } } },
    }),
    prisma.campaign.count({ where }),
  ])

  return NextResponse.json(
    paginatedResponse(rows.map((row) => toCampaignListItemDto(row)), total, page, pageSize),
  )
}
