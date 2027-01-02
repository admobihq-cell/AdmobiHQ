import { nairobiDay, orgDisplayName, type ListFilters, type OpsAdvertiserOrgListItemDto } from "@workspace/ops-contracts"

import { resolveCustomerIdentities } from "@/lib/advertiser/advertiser-org"
import { prisma } from "@/lib/prisma"
import { advertiserOrgWhere, inOrder } from "@/lib/queries/list-filters"

/**
 * Advertiser organizations as the ops list and its export show them. `owners` looks each owner up in Clerk for
 * the picture and name; the export has no such column, and would otherwise ask about thousands of people.
 */
export async function advertiserOrgRows(
  filters: ListFilters,
  { skip = 0, take, owners, id }: { skip?: number; take: number; owners: boolean; /** Just this one. */ id?: number },
): Promise<OpsAdvertiserOrgListItemDto[]> {
  const rows = await prisma.advertiserOrg.findMany({
    where: { ...advertiserOrgWhere(filters), id },
    orderBy: inOrder(),
    skip,
    take,
    include: {
      _count: { select: { members: { where: { removed_at: null } }, campaigns: true } },
      members: { where: { is_owner: true, removed_at: null }, select: { clerk_user_id: true }, take: 1 },
    },
  })

  // One query each for the whole set, instead of a subquery per row.
  const orgIds = rows.map((r) => r.id)
  const today = new Date(nairobiDay(new Date()))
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
    owners ? resolveCustomerIdentities(rows.flatMap((r) => r.members.map((m) => m.clerk_user_id))) : null,
  ])
  const liveBy = new Map(live.map((r) => [r.org_id, r._count._all]))
  const walletBy = new Map(wallet.map((r) => [r.org_id, r]))
  const activityBy = new Map(campaignActivity.map((r) => [r.org_id, r._max.updated_at]))

  return rows.map((row) => {
    const w = walletBy.get(row.id)
    const stamps = [activityBy.get(row.id), w?._max.created_at].filter((d): d is Date => !!d)
    const last = stamps.length ? new Date(Math.max(...stamps.map((d) => d.getTime()))) : null
    const owner = identities?.get(row.members[0]?.clerk_user_id ?? "")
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
}
