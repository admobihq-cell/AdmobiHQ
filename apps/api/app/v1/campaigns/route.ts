import { NextResponse } from "next/server"

import { paginatedResponse, paginationSchema } from "@workspace/ops-contracts"

import { requireOpsPermissionAccess } from "@/lib/api-utils"
import { prisma } from "@/lib/prisma"
import { campaignPage } from "@/lib/queries/campaigns"
import { campaignWhere, cleanFilters } from "@/lib/queries/list-filters"

export async function GET(req: Request) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const { searchParams } = new URL(req.url)
  const { page, pageSize } = paginationSchema.parse({
    page: searchParams.get("page") ?? 1,
    pageSize: searchParams.get("pageSize") ?? 20,
  })
  const filters = cleanFilters("campaigns", Object.fromEntries(searchParams))
  const [items, total] = await Promise.all([
    campaignPage(filters, { skip: (page - 1) * pageSize, take: pageSize }),
    prisma.campaign.count({ where: campaignWhere(filters) }),
  ])
  return NextResponse.json(paginatedResponse(items, total, page, pageSize))
}
