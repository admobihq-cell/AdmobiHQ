import { NextResponse } from "next/server"
import { OPS_LISTS, paginationSchema } from "@workspace/ops-contracts"

import { toAuditEventDto } from "@/lib/audit"
import { jsonError, paginatedResponse, requireOpsPermissionAccess } from "@/lib/api-utils"
import { prisma } from "@/lib/prisma"
import { activityWhere, cleanFilters, inOrder } from "@/lib/queries/list-filters"

export async function GET(req: Request) {
  const auth = await requireOpsPermissionAccess("activity")
  if (auth.error) return auth.error

  const { searchParams } = new URL(req.url)
  const params = paginationSchema.parse({
    page: searchParams.get("page") ?? 1,
    pageSize: searchParams.get("pageSize") ?? 20,
    search: searchParams.get("search") ?? undefined,
    sortBy: searchParams.get("sortBy") ?? "created_at",
    sortDir: searchParams.get("sortDir") ?? "desc",
  })

  // Left out, an unknown value would show every row as if it were the answer. Not so for `search`: it is a search box,
  // and one with only spaces in it is an empty one.
  const given = Object.fromEntries([...searchParams].filter(([name]) => name in OPS_LISTS.activity.filters))
  const filters = cleanFilters("activity", given)
  const unknown = Object.keys(given).filter((name) => given[name] && name !== "search" && !filters[name])
  if (unknown.length > 0) return jsonError(`This list has no such ${unknown.join(", ")}`, 400)
  const where = activityWhere(filters)

  try {
    const [total, rows] = await Promise.all([
      prisma.auditEvent.count({ where }),
      prisma.auditEvent.findMany({
        where,
        orderBy: inOrder(params.sortDir),
        skip: (params.page - 1) * params.pageSize,
        take: params.pageSize,
      }),
    ])

    return NextResponse.json(
      paginatedResponse(
        rows.map(toAuditEventDto),
        total,
        params.page,
        params.pageSize,
      ),
    )
  } catch (error: unknown) {
    console.error("[ops /v1/audit GET]", error)
    return jsonError(
      error instanceof Error ? error.message : "Database query failed",
      503,
    )
  }
}
