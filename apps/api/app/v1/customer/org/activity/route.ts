import type { Prisma } from "@prisma/client"
import { NextResponse } from "next/server"

import { advertiserActivityQuerySchema } from "@workspace/ops-contracts"

import {
  advertiserActivitySearch,
  advertiserActivityWhere,
  decodeActivityCursor,
  encodeActivityCursor,
  toAdvertiserActivityItems,
} from "@/lib/advertiser/advertiser-activity"
import { parseReportQuery } from "@/lib/analytics/parse-report-query"
import { jsonError, requireCustomerPermissionAccess } from "@/lib/api-utils"
import { prisma } from "@/lib/prisma"

const DAY_MS = 86_400_000

/** Filters: `q`, `kind`, `range` or `from` + `to` (all time without them), `sort`. Needs `activity:read`. */
export async function GET(req: Request) {
  const auth = await requireCustomerPermissionAccess("activity:read", { allow: "suspended_org" })
  if (auth.error) return auth.error

  const url = new URL(req.url)
  const { searchParams } = url
  const parsed = advertiserActivityQuerySchema.safeParse({
    cursor: searchParams.get("cursor") ?? undefined,
    limit: searchParams.get("limit") ?? undefined,
    q: searchParams.get("q") || undefined,
    kind: searchParams.get("kind") || undefined,
    sort: searchParams.get("sort") || undefined,
  })
  if (!parsed.success) return jsonError("Invalid query", 400, parsed.error.flatten())

  const { limit, q, kind, sort } = parsed.data
  const cursor = parsed.data.cursor ? decodeActivityCursor(parsed.data.cursor) : null
  if (parsed.data.cursor && !cursor) return jsonError("Invalid cursor", 400)

  const where: Prisma.AuditEventWhereInput[] = [advertiserActivityWhere(auth.access.orgId, kind)]
  const period = searchParams.get("range")
  if ((period && period !== "all") || searchParams.get("from") || searchParams.get("to")) {
    const { range, error } = parseReportQuery(url)
    if (error) return error
    // The days are Nairobi's.
    const startOf = (day: string) => new Date(`${day}T00:00:00+03:00`)
    where.push({ created_at: { gte: startOf(range.start), lt: new Date(startOf(range.end).getTime() + DAY_MS) } })
  }
  if (q) where.push(await advertiserActivitySearch(auth.access.orgId, q))
  const oldestFirst = sort === "oldest"
  if (cursor) {
    const at = new Date(cursor.createdAt)
    where.push({
      OR: oldestFirst
        ? [{ created_at: { gt: at } }, { created_at: at, id: { gt: cursor.id } }]
        : [{ created_at: { lt: at } }, { created_at: at, id: { lt: cursor.id } }],
    })
  }
  const direction = oldestFirst ? "asc" : "desc"

  const rows = await prisma.auditEvent.findMany({
    where: { AND: where },
    orderBy: [{ created_at: direction }, { id: direction }],
    take: limit + 1,
    select: {
      id: true,
      actor_type: true,
      actor_user_id: true,
      action: true,
      entity_type: true,
      entity_id: true,
      created_at: true,
    },
  })

  const page = rows.slice(0, limit)
  const items = await toAdvertiserActivityItems(page, auth.access.orgId)
  const last = page[page.length - 1]
  const nextCursor =
    rows.length > limit && last ? encodeActivityCursor(last.created_at, last.id) : null

  return NextResponse.json({ items, nextCursor })
}
