import { NextResponse } from "next/server"

import { CAMPAIGN_MARKETS, DAYPARTS, areaCapacityUpdateSchema, type AreaCapacityDto } from "@workspace/ops-contracts"

import { auditFromOpsUser } from "@/lib/audit"
import { parseJsonBody, requireOpsPermissionAccess } from "@/lib/api-utils"
import { prisma } from "@/lib/prisma"

export const dynamic = "force-dynamic"

/** Every area and period; `screen_hours` is null where ops hasn't entered any. */
async function readAll(): Promise<{ cells: AreaCapacityDto[] }> {
  const rows = await prisma.areaCapacity.findMany()
  const hours = new Map(rows.map((r) => [`${r.market}|${r.daypart}`, Number(r.screen_hours)]))
  return {
    cells: CAMPAIGN_MARKETS.flatMap((market) =>
      DAYPARTS.map((daypart) => ({ market, daypart, screen_hours: hours.get(`${market}|${daypart}`) ?? null })),
    ),
  }
}

export async function GET() {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error
  return NextResponse.json(await readAll())
}

/** Sets hours for the cells sent. Lowering one below what's sold is allowed: it happens when taxis
 * leave the fleet, and the calendar then shows the area as oversold. */
export async function PUT(req: Request) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const parsed = await parseJsonBody(req, areaCapacityUpdateSchema)
  if ("error" in parsed) return parsed.error
  // Same order as the booking lock, so an edit and a booking can't deadlock.
  const cells = [...parsed.data.cells].sort((a, b) =>
    `${a.market}|${a.daypart}` < `${b.market}|${b.daypart}` ? -1 : 1,
  )

  await prisma.$transaction(
    cells.map(({ market, daypart, screen_hours }) =>
      screen_hours == null
        ? prisma.areaCapacity.deleteMany({ where: { market, daypart } })
        : prisma.areaCapacity.upsert({
            where: { market_daypart: { market, daypart } },
            create: { market, daypart, screen_hours, updated_by_email: auth.access.email },
            update: { screen_hours, updated_by_email: auth.access.email },
          }),
    ),
  )
  await auditFromOpsUser(auth.access, {
    action: "update",
    entity_type: "area_capacity",
    summary: `Screen hours set: ${cells.map((c) => `${c.market} ${c.daypart} ${c.screen_hours ?? "not limited"}`).join(", ")}`,
  })
  return NextResponse.json(await readAll())
}
