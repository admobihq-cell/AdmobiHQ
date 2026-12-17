import { NextResponse } from "next/server"

import { campaignStage, groupByStage, type CampaignBoardDto } from "@workspace/ops-contracts"

import { requireOpsPermissionAccess } from "@/lib/api-utils"
import { toCampaignBoardItemDto } from "@/lib/campaigns/campaign-dto"
import { prisma } from "@/lib/prisma"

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
    orderBy: { created_at: "desc" },
    include: { _count: { select: { creatives: true } }, org: { select: { name: true, deleted_at: true } } },
  })

  const items = rows.map((row) => toCampaignBoardItemDto(row))
  const columns = groupByStage(items, (i) => campaignStage(i.status, i.flight_phase), PER_COLUMN).filter(
    (column) => column.stage !== "draft",
  )

  return NextResponse.json({ columns } satisfies CampaignBoardDto)
}
