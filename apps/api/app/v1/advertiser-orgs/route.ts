import { NextResponse } from "next/server"

import { paginatedResponse, paginationSchema, orgDisplayName } from "@workspace/ops-contracts"
import type { OpsAdvertiserOrgListItemDto } from "@workspace/ops-contracts"

import { requireOpsPermissionAccess } from "@/lib/api-utils"
import { resolveCustomerIdentities } from "@/lib/advertiser/advertiser-org"
import { prisma } from "@/lib/prisma"

/** Ops directory of advertiser organizations — who shares an account. */
export async function GET(req: Request) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const { searchParams } = new URL(req.url)
  const { page, pageSize } = paginationSchema.parse({
    page: searchParams.get("page") ?? 1,
    pageSize: searchParams.get("pageSize") ?? 20,
  })
  const search = searchParams.get("search")?.trim() || undefined

  const where = search
    ? { name: { contains: search, mode: "insensitive" as const } }
    : {}

  const [rows, total] = await Promise.all([
    prisma.advertiserOrg.findMany({
      where,
      orderBy: { created_at: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        _count: {
          select: {
            members: { where: { removed_at: null } },
            campaigns: true,
          },
        },
        members: { where: { is_owner: true, removed_at: null }, select: { clerk_user_id: true }, take: 1 },
      },
    }),
    prisma.advertiserOrg.count({ where }),
  ])

  // Per-page aggregates, one query each, instead of a subquery per row.
  const orgIds = rows.map((r) => r.id)
  const today = new Date(new Date().toISOString().slice(0, 10))
  const [live, wallet, campaignActivity, identities] = await Promise.all([
    prisma.campaign.groupBy({
      by: ["org_id"],
      where: { org_id: { in: orgIds }, status: "approved", OR: [{ ends_on: null }, { ends_on: { gte: today } }] },
      _count: { _all: true },
    }),
    prisma.walletTransaction.groupBy({
      by: ["org_id"],
      where: { org_id: { in: orgIds } },
      _sum: { amount_kes: true },
      _max: { created_at: true },
    }),
    prisma.campaign.groupBy({ by: ["org_id"], where: { org_id: { in: orgIds } }, _max: { updated_at: true } }),
    resolveCustomerIdentities(rows.flatMap((r) => r.members.map((m) => m.clerk_user_id))),
  ])
  const liveBy = new Map(live.map((r) => [r.org_id, r._count._all]))
  const walletBy = new Map(wallet.map((r) => [r.org_id, r]))
  const activityBy = new Map(campaignActivity.map((r) => [r.org_id, r._max.updated_at]))

  const items: OpsAdvertiserOrgListItemDto[] = rows.map((row) => {
    const w = walletBy.get(row.id)
    const stamps = [activityBy.get(row.id), w?._max.created_at].filter((d): d is Date => !!d)
    const last = stamps.length ? new Date(Math.max(...stamps.map((d) => d.getTime()))) : null
    const owner = identities.get(row.members[0]?.clerk_user_id ?? "")
    return {
      id: row.id,
      name: orgDisplayName(row),
      memberCount: row._count.members,
      campaignCount: row._count.campaigns,
      liveCampaignCount: liveBy.get(row.id) ?? 0,
      createdAt: row.created_at.toISOString(),
      lastActivityAt: last?.toISOString() ?? null,
      walletBalanceKes: Math.round(Number(w?._sum.amount_kes ?? 0) * 100) / 100,
      billingEmail: row.billing_email,
      hasTaxPin: !!row.tax_pin?.trim(),
      deletedAt: row.deleted_at?.toISOString() ?? null,
      ownerName: owner?.name ?? owner?.email ?? null,
      ownerImageUrl: owner?.imageUrl ?? null,
    }
  })

  return NextResponse.json(paginatedResponse(items, total, page, pageSize))
}
