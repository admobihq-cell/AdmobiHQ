import { NextResponse } from "next/server"

import { paginatedResponse, paginationSchema } from "@workspace/ops-contracts"

import { requireOpsPermissionAccess } from "@/lib/api-utils"
import { toCampaignListItemDto } from "@/lib/campaigns/campaign-dto"
import { prisma } from "@/lib/prisma"
import { campaignOrder, campaignWhere, cleanFilters } from "@/lib/queries/list-filters"

export async function GET(req: Request) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const { searchParams } = new URL(req.url)
  const { page, pageSize } = paginationSchema.parse({
    page: searchParams.get("page") ?? 1,
    pageSize: searchParams.get("pageSize") ?? 20,
  })
  const filters = cleanFilters("campaigns", Object.fromEntries(searchParams))
  const where = campaignWhere(filters)

  const [rows, total] = await Promise.all([
    prisma.campaign.findMany({
      where,
      orderBy: campaignOrder(filters),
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
