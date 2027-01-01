import { NextResponse } from "next/server"

import { campaignStage, groupByStage, type CampaignBoardDto, type CampaignBoardItemDto } from "@workspace/ops-contracts"

import { suspendedOrgIds } from "@/lib/access/restrictions"
import { requireOpsPermissionAccess } from "@/lib/api-utils"
import { toCampaignBoardItemDto } from "@/lib/campaigns/campaign-dto"
import { prisma } from "@/lib/prisma"
import { CAMPAIGN_LIST_INCLUDE } from "@/lib/queries/campaigns"
import { inOrder } from "@/lib/queries/list-filters"

const PER_COLUMN = 50

/** The ops campaigns board: every non-draft campaign, grouped by the same stage
 * helper the advertiser board uses, newest first, capped per column. */
export async function GET() {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  // ponytail: loads every non-draft campaign and groups in memory; switch to per-stage queries if this passes a few thousand rows.
  const rows = await prisma.campaign.findMany({
    // Not DEFAULT_LIST_STATUSES: a status added later must still reach the board (as Closed), not vanish.
    where: { status: { not: "draft" } },
    orderBy: inOrder(),
    include: CAMPAIGN_LIST_INCLUDE,
  })

  // Budget waiting to be added to a campaign goes on top of its column; the rest keep their order.
  const first = (item: CampaignBoardItemDto) => Number(item.status === "submitted" && item.adds_budget === true)
  const suspended = new Set(await suspendedOrgIds())
  const items = rows
    .map((row) => ({ ...toCampaignBoardItemDto(row), org_suspended: row.org_id !== null && suspended.has(row.org_id) }))
    .sort((a, b) => first(b) - first(a))
  const columns = groupByStage(items, (i) => campaignStage(i.status, i.flight_phase), PER_COLUMN).filter(
    (column) => column.stage !== "draft",
  )

  return NextResponse.json({ columns } satisfies CampaignBoardDto)
}
