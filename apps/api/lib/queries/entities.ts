import type { Prisma } from "@prisma/client"

import {
  paginationSchema,
  type PaginationParams,
} from "@workspace/ops-contracts"
import { prisma } from "@/lib/prisma"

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

function serializeEntityDates<T extends { created_at: Date }>(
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
  const where: Prisma.DriverWhereInput = { deleted_at: null }

  if (parsed.search) {
    where.OR = [
      { name: { contains: parsed.search, mode: "insensitive" } },
      { email: { contains: parsed.search, mode: "insensitive" } },
      { phone: { contains: parsed.search, mode: "insensitive" } },
    ]
  }
  if (params.city) where.city = params.city
  if (params.status) where.status = params.status
  if (params.vehicleType) where.vehicle_type = params.vehicleType

  const [items, total] = await Promise.all([
    prisma.driver.findMany({
      where,
      orderBy: { created_at: parsed.sortDir },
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
  const where: Prisma.FleetPartnerWhereInput = { deleted_at: null }

  if (parsed.search) {
    where.OR = [
      { company_name: { contains: parsed.search, mode: "insensitive" } },
      { email: { contains: parsed.search, mode: "insensitive" } },
      { primary_contact_name: { contains: parsed.search, mode: "insensitive" } },
    ]
  }
  if (params.city) where.city = params.city
  if (params.status) where.status = params.status

  const [items, total] = await Promise.all([
    prisma.fleetPartner.findMany({
      where,
      orderBy: { created_at: parsed.sortDir },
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
  const where: Prisma.LeadWhereInput = { deleted_at: null }

  if (parsed.search) {
    where.OR = [
      { contact_name: { contains: parsed.search, mode: "insensitive" } },
      { email: { contains: parsed.search, mode: "insensitive" } },
      { company_name: { contains: parsed.search, mode: "insensitive" } },
    ]
  }
  if (params.budget) where.budget_range = params.budget
  if (params.status) where.status = params.status

  const sortField = ["created_at", "contact_name", "company_name", "status"].includes(
    parsed.sortBy ?? "",
  )
    ? parsed.sortBy!
    : "created_at"

  const [items, total] = await Promise.all([
    prisma.lead.findMany({
      where,
      orderBy: { [sortField]: parsed.sortDir },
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
  const where: Prisma.WaitlistEntryWhereInput = { deleted_at: null }

  if (parsed.search) {
    where.email = { contains: parsed.search, mode: "insensitive" }
  }

  const [items, total] = await Promise.all([
    prisma.waitlistEntry.findMany({
      where,
      orderBy: { created_at: parsed.sortDir },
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
  const where: Prisma.MediaKitRequestWhereInput = { deleted_at: null }

  if (parsed.search) {
    where.OR = [
      { name: { contains: parsed.search, mode: "insensitive" } },
      { email: { contains: parsed.search, mode: "insensitive" } },
    ]
  }

  const [items, total] = await Promise.all([
    prisma.mediaKitRequest.findMany({
      where,
      orderBy: { created_at: parsed.sortDir },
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
  const where: Prisma.SupportCaseWhereInput = {}

  if (parsed.search) {
    where.OR = [
      { subject: { contains: parsed.search, mode: "insensitive" } },
      { contact_name: { contains: parsed.search, mode: "insensitive" } },
      { contact_email: { contains: parsed.search, mode: "insensitive" } },
    ]
  }
  if (params.status) where.status = params.status
  if (params.category) where.category = params.category
  if (params.assignedToClerkId) where.assigned_to_clerk_id = params.assignedToClerkId

  const sortField = ["created_at", "updated_at", "status", "priority"].includes(
    parsed.sortBy ?? "",
  )
    ? parsed.sortBy!
    : "created_at"

  const [items, total] = await Promise.all([
    prisma.supportCase.findMany({
      where,
      orderBy: { [sortField]: parsed.sortDir },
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
  const where: Prisma.SafetyIncidentWhereInput = {}

  if (parsed.search) {
    where.OR = [
      { driver_name: { contains: parsed.search, mode: "insensitive" } },
      { driver_phone: { contains: parsed.search, mode: "insensitive" } },
      { description: { contains: parsed.search, mode: "insensitive" } },
    ]
  }
  if (params.status) where.status = params.status
  if (params.type) where.type = params.type
  if (params.severity) where.severity = params.severity

  const sortField = ["created_at", "updated_at", "status", "severity"].includes(
    parsed.sortBy ?? "",
  )
    ? parsed.sortBy!
    : "created_at"

  const [items, total] = await Promise.all([
    prisma.safetyIncident.findMany({
      where,
      omit: { logged_by_clerk_id: true, client_request_id: true },
      orderBy: { [sortField]: parsed.sortDir },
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

  // Ops sees deleted rows too (shown with a "Deleted" status, not hidden) —
  // only the public customer feed filters them out.
  const where = parsed.search
    ? {
        OR: [
          { title: { contains: parsed.search, mode: "insensitive" as const } },
          { body: { contains: parsed.search, mode: "insensitive" as const } },
        ],
      }
    : {}
  const [items, total] = await Promise.all([
    prisma.announcementBroadcast.findMany({
      where,
      orderBy: { created_at: parsed.sortDir },
      skip: (parsed.page - 1) * parsed.pageSize,
      take: parsed.pageSize,
    }),
    prisma.announcementBroadcast.count({ where }),
  ])

  return toPaginatedResult(items, total, parsed.page, parsed.pageSize)
}
