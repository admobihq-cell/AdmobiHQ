import {
  paginationSchema,
  type PaginationParams,
} from "@workspace/ops-contracts"
import { prisma } from "@/lib/prisma"
import {
  announcementWhere,
  cleanFilters,
  driverWhere,
  fleetWhere,
  inOrder,
  leadWhere,
  mediaKitWhere,
  safetyWhere,
  supportWhere,
  waitlistWhere,
} from "@/lib/queries/list-filters"

type PaginatedResult<T> = {
  items: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

type SerializedEntity<T extends { created_at: Date }> = {
  [K in keyof T]: T[K] extends Date
    ? string
    : Date extends NonNullable<T[K]>
      ? Exclude<T[K], Date> | string
      : T[K]
}

type SerializedPaginatedResult<T extends { created_at: Date }> = PaginatedResult<
  SerializedEntity<T>
>

export function serializeEntityDates<T extends { created_at: Date }>(
  items: T[],
): SerializedEntity<T>[] {
  return items.map((item) => {
    const out: Record<string, unknown> = { ...item }
    for (const [key, value] of Object.entries(item)) {
      if (value instanceof Date) {
        out[key] = value.toISOString()
      }
    }
    return out as SerializedEntity<T>
  })
}

function toPaginatedResult<T extends { created_at: Date }>(
  items: T[],
  total: number,
  page: number,
  pageSize: number,
): SerializedPaginatedResult<T> {
  return {
    items: serializeEntityDates(items),
    total,
    page,
    pageSize,
    totalPages: Math.ceil(total / pageSize),
  }
}

function parsePagination(params: Partial<PaginationParams> = {}) {
  return paginationSchema.parse({
    page: params.page ?? 1,
    pageSize: params.pageSize ?? 20,
    search: params.search,
    sortBy: params.sortBy,
    sortDir: params.sortDir ?? "desc",
  })
}

export async function listDrivers(
  params: Partial<PaginationParams> & {
    city?: string
    status?: string
    vehicleType?: string
  } = {},
): Promise<SerializedPaginatedResult<Awaited<ReturnType<typeof prisma.driver.findMany>>[number]>> {
  const parsed = parsePagination(params)
  const where = driverWhere(cleanFilters("drivers", params))

  const [items, total] = await Promise.all([
    prisma.driver.findMany({
      where,
      orderBy: inOrder(parsed.sortDir),
      skip: (parsed.page - 1) * parsed.pageSize,
      take: parsed.pageSize,
    }),
    prisma.driver.count({ where }),
  ])

  return toPaginatedResult(items, total, parsed.page, parsed.pageSize)
}

export async function listFleetPartners(
  params: Partial<PaginationParams> & { city?: string; status?: string } = {},
): Promise<
  SerializedPaginatedResult<Awaited<ReturnType<typeof prisma.fleetPartner.findMany>>[number]>
> {
  const parsed = parsePagination(params)
  const where = fleetWhere(cleanFilters("fleet", params))

  const [items, total] = await Promise.all([
    prisma.fleetPartner.findMany({
      where,
      orderBy: inOrder(parsed.sortDir),
      skip: (parsed.page - 1) * parsed.pageSize,
      take: parsed.pageSize,
    }),
    prisma.fleetPartner.count({ where }),
  ])

  return toPaginatedResult(items, total, parsed.page, parsed.pageSize)
}

export async function listLeads(
  params: Partial<PaginationParams> & { budget?: string; status?: string } = {},
): Promise<SerializedPaginatedResult<Awaited<ReturnType<typeof prisma.lead.findMany>>[number]>> {
  const parsed = parsePagination({
    ...params,
    sortBy: params.sortBy ?? "created_at",
  })
  const where = leadWhere(cleanFilters("leads", params))

  const sortField = ["created_at", "contact_name", "company_name", "status"].includes(
    parsed.sortBy ?? "",
  )
    ? parsed.sortBy!
    : "created_at"

  const [items, total] = await Promise.all([
    prisma.lead.findMany({
      where,
      orderBy: inOrder(parsed.sortDir, sortField),
      skip: (parsed.page - 1) * parsed.pageSize,
      take: parsed.pageSize,
    }),
    prisma.lead.count({ where }),
  ])

  return toPaginatedResult(items, total, parsed.page, parsed.pageSize)
}

export async function listWaitlist(
  params: Partial<PaginationParams> = {},
): Promise<
  SerializedPaginatedResult<Awaited<ReturnType<typeof prisma.waitlistEntry.findMany>>[number]>
> {
  const parsed = parsePagination(params)
  const where = waitlistWhere(cleanFilters("waitlist", params))

  const [items, total] = await Promise.all([
    prisma.waitlistEntry.findMany({
      where,
      orderBy: inOrder(parsed.sortDir),
      skip: (parsed.page - 1) * parsed.pageSize,
      take: parsed.pageSize,
    }),
    prisma.waitlistEntry.count({ where }),
  ])

  return toPaginatedResult(items, total, parsed.page, parsed.pageSize)
}

export async function listMediaKitRequests(
  params: Partial<PaginationParams> = {},
): Promise<
  SerializedPaginatedResult<Awaited<ReturnType<typeof prisma.mediaKitRequest.findMany>>[number]>
> {
  const parsed = parsePagination(params)
  const where = mediaKitWhere(cleanFilters("media_kit", params))

  const [items, total] = await Promise.all([
    prisma.mediaKitRequest.findMany({
      where,
      orderBy: inOrder(parsed.sortDir),
      skip: (parsed.page - 1) * parsed.pageSize,
      take: parsed.pageSize,
    }),
    prisma.mediaKitRequest.count({ where }),
  ])

  return toPaginatedResult(items, total, parsed.page, parsed.pageSize)
}

export async function listSupportCases(
  params: Partial<PaginationParams> & {
    status?: string
    category?: string
    assignedToClerkId?: string
  } = {},
): Promise<
  SerializedPaginatedResult<Awaited<ReturnType<typeof prisma.supportCase.findMany>>[number]>
> {
  const parsed = parsePagination({
    ...params,
    sortBy: params.sortBy ?? "created_at",
  })
  const where = supportWhere(cleanFilters("support", params))

  const sortField = ["created_at", "updated_at", "status", "priority"].includes(
    parsed.sortBy ?? "",
  )
    ? parsed.sortBy!
    : "created_at"

  const [items, total] = await Promise.all([
    prisma.supportCase.findMany({
      where,
      orderBy: inOrder(parsed.sortDir, sortField),
      skip: (parsed.page - 1) * parsed.pageSize,
      take: parsed.pageSize,
    }),
    prisma.supportCase.count({ where }),
  ])

  return toPaginatedResult(items, total, parsed.page, parsed.pageSize)
}

/**
 * The ops SOS queue. Mirrors listSupportCases, with the photo count included
 * so the list can show "3 photos" without an N+1 per row.
 */
export async function listSafetyIncidents(
  params: Partial<PaginationParams> & {
    status?: string
    type?: string
    severity?: string
  } = {},
) {
  const parsed = parsePagination({
    ...params,
    sortBy: params.sortBy ?? "created_at",
  })
  const where = safetyWhere(cleanFilters("safety", params))

  const sortField = ["created_at", "updated_at", "status", "severity"].includes(
    parsed.sortBy ?? "",
  )
    ? parsed.sortBy!
    : "created_at"

  const [items, total] = await Promise.all([
    prisma.safetyIncident.findMany({
      where,
      omit: { logged_by_clerk_id: true, client_request_id: true },
      orderBy: inOrder(parsed.sortDir, sortField),
      skip: (parsed.page - 1) * parsed.pageSize,
      take: parsed.pageSize,
      include: { _count: { select: { photos: true } } },
    }),
    prisma.safetyIncident.count({ where }),
  ])

  return toPaginatedResult(items, total, parsed.page, parsed.pageSize)
}

export async function listAnnouncementBroadcasts(
  params: Partial<PaginationParams> = {},
): Promise<
  SerializedPaginatedResult<Awaited<ReturnType<typeof prisma.announcementBroadcast.findMany>>[number]>
> {
  const parsed = parsePagination(params)
  const where = announcementWhere(cleanFilters("announcements", params))

  const [items, total] = await Promise.all([
    prisma.announcementBroadcast.findMany({
      where,
      orderBy: inOrder(parsed.sortDir),
      skip: (parsed.page - 1) * parsed.pageSize,
      take: parsed.pageSize,
    }),
    prisma.announcementBroadcast.count({ where }),
  ])

  return toPaginatedResult(items, total, parsed.page, parsed.pageSize)
}
