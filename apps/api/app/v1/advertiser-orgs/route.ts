import { NextResponse } from "next/server"

import { paginatedResponse, paginationSchema } from "@workspace/ops-contracts"

import { requireOpsPermissionAccess } from "@/lib/api-utils"
import { prisma } from "@/lib/prisma"
import { advertiserOrgRows } from "@/lib/queries/advertiser-orgs"
import { advertiserOrgWhere, cleanFilters } from "@/lib/queries/list-filters"

/** Ops directory of advertiser organizations — who shares an account. */
export async function GET(req: Request) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const { searchParams } = new URL(req.url)
  const { page, pageSize } = paginationSchema.parse({
    page: searchParams.get("page") ?? 1,
    pageSize: searchParams.get("pageSize") ?? 20,
  })
  const filters = cleanFilters("advertiser_orgs", Object.fromEntries(searchParams))
  const [items, total] = await Promise.all([
    advertiserOrgRows(filters, { skip: (page - 1) * pageSize, take: pageSize, owners: true }),
    prisma.advertiserOrg.count({ where: advertiserOrgWhere(filters) }),
  ])

  return NextResponse.json(paginatedResponse(items, total, page, pageSize))
}
