import type { Prisma } from "@prisma/client"

import type { CampaignListItemDto, ListFilters } from "@workspace/ops-contracts"

import { suspendedOrgIds } from "@/lib/access/restrictions"
import { toCampaignListItemDto } from "@/lib/campaigns/campaign-dto"
import { OPEN_CHANGE } from "@/lib/campaigns/campaign-store"
import { prisma } from "@/lib/prisma"
import { campaignOrder, campaignWhere } from "@/lib/queries/list-filters"

/** What the ops campaign lists and the board read beside the campaign itself. */
export const CAMPAIGN_LIST_INCLUDE = {
  _count: { select: { creatives: true } },
  org: { select: { name: true, deleted_at: true } },
  creativeChanges: { where: OPEN_CHANGE, select: { status: true } },
} satisfies Prisma.CampaignInclude

/** Its campaign may already be running, so every day it waits is a day lost. */
const ADDS_BUDGET = { status: "submitted", continues_mode: "add_budget", continues_campaign_id: { not: null } } satisfies Prisma.CampaignWhereInput
// Written out, because in SQL "not add_budget" leaves out the campaigns with no mode at all.
const REST: Prisma.CampaignWhereInput = {
  OR: [{ status: { not: "submitted" } }, { continues_mode: null }, { continues_mode: { not: "add_budget" } }, { continues_campaign_id: null }],
}

/** One page of the ops campaigns list. The review queue, longest wait first, starts with the budget to be added. */
export async function campaignPage(filters: ListFilters, { skip = 0, take }: { skip?: number; take: number }): Promise<CampaignListItemDto[]> {
  const read = (part: Prisma.CampaignWhereInput, from: number, count: number) =>
    prisma.campaign.findMany({
      where: { AND: [campaignWhere(filters), part] },
      orderBy: campaignOrder(filters),
      skip: from,
      take: count,
      include: CAMPAIGN_LIST_INCLUDE,
    })
  const suspended = new Set(await suspendedOrgIds())
  const toItem = (row: Awaited<ReturnType<typeof read>>[number]) => ({ ...toCampaignListItemDto(row), org_suspended: row.org_id !== null && suspended.has(row.org_id) })
  if (filters.sort !== "oldest") return (await read({}, skip, take)).map(toItem)

  const [first, top] = await Promise.all([prisma.campaign.count({ where: { AND: [campaignWhere(filters), ADDS_BUDGET] } }), read(ADDS_BUDGET, skip, take)])
  const rest = top.length < take ? await read(REST, Math.max(0, skip - first), take - top.length) : []
  return [...top, ...rest].map(toItem)
}
