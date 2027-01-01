import type { Prisma } from "@prisma/client"

import { nairobiDay, readListFilters, type CampaignPeriod, type ListFilters, type OpsListKey } from "@workspace/ops-contracts"

import { DEFAULT_LIST_STATUSES } from "@/lib/campaigns/campaign-store"

/**
 * One `where` per ops list, shared by the list and its export, so a file always holds what the screen shows.
 * Everything passes through `cleanFilters` first: a value the list doesn't know never reaches the database.
 */

/** Keeps the filters this list understands. Postgres refuses a null byte, so those are taken out. */
export function cleanFilters(list: OpsListKey, input: Record<string, unknown>): ListFilters {
  const given: Record<string, string> = {}
  for (const [name, value] of Object.entries(input)) {
    const text = typeof value === "string" ? value.replaceAll("\0", "").trim().slice(0, 200) : ""
    if (text) given[name] = text
  }
  return readListFilters(list, given).filters
}

/** Newest first, or by another column. `id` settles ties, so no row repeats or goes missing between pages. */
export function inOrder<F extends string = "created_at">(dir: "asc" | "desc" = "desc", field = "created_at" as F) {
  return [{ [field]: dir } as Record<F, "asc" | "desc">, { id: dir }]
}

const has = (text: string) => ({ contains: text, mode: "insensitive" as const })

export function leadWhere(f: ListFilters): Prisma.LeadWhereInput {
  return {
    deleted_at: null,
    status: f.status,
    budget_range: f.budget,
    ...(f.search ? { OR: [{ contact_name: has(f.search) }, { email: has(f.search) }, { company_name: has(f.search) }] } : {}),
  }
}

export function fleetWhere(f: ListFilters): Prisma.FleetPartnerWhereInput {
  return {
    deleted_at: null,
    status: f.status,
    city: f.city,
    ...(f.search
      ? { OR: [{ company_name: has(f.search) }, { email: has(f.search) }, { primary_contact_name: has(f.search) }] }
      : {}),
  }
}

export function driverWhere(f: ListFilters): Prisma.DriverWhereInput {
  return {
    deleted_at: null,
    status: f.status,
    city: f.city,
    vehicle_type: f.vehicleType,
    ...(f.search ? { OR: [{ name: has(f.search) }, { email: has(f.search) }, { phone: has(f.search) }] } : {}),
  }
}

export function waitlistWhere(f: ListFilters): Prisma.WaitlistEntryWhereInput {
  return { deleted_at: null, ...(f.search ? { email: has(f.search) } : {}) }
}

export function mediaKitWhere(f: ListFilters): Prisma.MediaKitRequestWhereInput {
  return { deleted_at: null, ...(f.search ? { OR: [{ name: has(f.search) }, { email: has(f.search) }] } : {}) }
}

/** Midnight in Nairobi at the start of the period. "7d" is today and the six days before it. */
export function periodStart(period: CampaignPeriod, now = new Date()): Date {
  const today = nairobiDay(now)
  if (period === "this_month") return new Date(`${today.slice(0, 7)}-01T00:00:00+03:00`)
  return new Date(new Date(`${today}T00:00:00+03:00`).getTime() - ((period === "7d" ? 7 : 30) - 1) * 86_400_000)
}

export function campaignWhere(f: ListFilters, now = new Date()): Prisma.CampaignWhereInput {
  return {
    // Drafts only when asked for by name: an advertiser still filling in the form isn't ops's concern.
    status: f.status ?? { in: DEFAULT_LIST_STATUSES },
    // A campaign can run in several areas, stored as "CBD, Westlands". No area's name is part of another's.
    ...(f.market ? { market: { contains: f.market } } : {}),
    ...(f.period ? { submitted_at: { gte: periodStart(f.period as CampaignPeriod, now) } } : {}),
    ...(f.artworkChange ? { creativeChanges: { some: { status: f.artworkChange } } } : {}),
    ...(f.search ? { OR: [{ name: has(f.search) }, { contact_email: has(f.search) }, { market: has(f.search) }] } : {}),
  }
}

/** The review queue asks for the longest wait first. */
export const campaignOrder = (f: ListFilters) => (f.sort === "oldest" ? inOrder("asc", "submitted_at") : inOrder())

/** Drafts are left out unless asked for: a driver still filling in the form isn't ops's concern. */
const APPLICATION_STATUSES = ["submitted", "approved", "rejected", "changes_requested"]

export function driverApplicationWhere(f: ListFilters): Prisma.DriverProfileWhereInput {
  return {
    status: f.status ?? { in: APPLICATION_STATUSES },
    ...(f.search ? { OR: [{ full_name: has(f.search) }, { phone: has(f.search) }, { city: has(f.search) }] } : {}),
  }
}

export function advertiserOrgWhere(f: ListFilters): Prisma.AdvertiserOrgWhereInput {
  return f.search ? { name: has(f.search) } : {}
}

export function safetyWhere(f: ListFilters): Prisma.SafetyIncidentWhereInput {
  return {
    status: f.status,
    type: f.type,
    severity: f.severity,
    ...(f.search ? { OR: [{ driver_name: has(f.search) }, { driver_phone: has(f.search) }, { description: has(f.search) }] } : {}),
  }
}

export function supportWhere(f: ListFilters): Prisma.SupportCaseWhereInput {
  return {
    status: f.status,
    category: f.category,
    assigned_to_clerk_id: f.assignedToClerkId,
    ...(f.search ? { OR: [{ subject: has(f.search) }, { contact_name: has(f.search) }, { contact_email: has(f.search) }] } : {}),
  }
}

/** Deleted ones too: ops sees them marked "Deleted". Only the customer feed hides them. */
export function announcementWhere(f: ListFilters): Prisma.AnnouncementBroadcastWhereInput {
  return f.search ? { OR: [{ title: has(f.search) }, { body: has(f.search) }] } : {}
}

export function activityWhere(f: ListFilters): Prisma.AuditEventWhereInput {
  return {
    entity_type: f.entity_type,
    action: f.action,
    app: f.app,
    ...(f.actor_email ? { actor_email: has(f.actor_email) } : {}),
    ...(f.search ? { OR: [{ summary: has(f.search) }, { actor_email: has(f.search) }, { entity_id: has(f.search) }] } : {}),
  }
}
