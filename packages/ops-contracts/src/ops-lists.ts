import { z } from "zod"

import {
  AUDIT_ACTIONS,
  AUDIT_APPS,
  AUDIT_ENTITY_TYPES,
  BUDGET_RANGES,
  CAMPAIGN_MARKETS,
  CAMPAIGN_STATUSES,
  CITIES,
  DRIVER_PROFILE_STATUSES,
  DRIVER_STATUSES,
  FLEET_STATUSES,
  LEAD_STATUSES,
  SAFETY_INCIDENT_STATUSES,
  SAFETY_INCIDENT_TYPES,
  SAFETY_SEVERITIES,
  SUPPORT_CATEGORIES,
  SUPPORT_STATUSES,
  VEHICLE_TYPES,
  type OpsPermission,
} from "./enums"
import { RESTRICTION_LABELS } from "./account-controls"
import type { OpsAdvertiserOrgListItemDto } from "./advertiser-org"
import { OPEN_CREATIVE_CHANGE_STATUSES, OPS_CREATIVE_CHANGE_LABELS } from "./creative-changes"
import { escalationNote } from "./escalation-note"
import { auditEntityLabel, formatDateTime, formatLabel } from "./format"
import { describeAudience } from "./outreach"
import type {
  AnnouncementDto,
  AuditEventDto,
  CampaignListItemDto,
  DriverApplicationListItemDto,
  DriverDto,
  FleetPartnerDto,
  LeadDto,
  MediaKitRequestDto,
  SafetyIncidentDto,
  SupportCaseDto,
  WaitlistEntryDto,
} from "./types"
import type { PlatformUserDto } from "./users"

/** The ops lists that can be filtered from the address bar, saved as a view and exported in full. */
export const OPS_LIST_KEYS = [
  "leads",
  "fleet",
  "drivers",
  "waitlist",
  "media_kit",
  "campaigns",
  "driver_applications",
  "advertiser_orgs",
  "safety",
  "support",
  "announcements",
  "activity",
  "users",
] as const
export type OpsListKey = (typeof OPS_LIST_KEYS)[number]

/** When a campaign was submitted. Kept as words so a saved view stays relative to today. */
export const CAMPAIGN_PERIODS = ["7d", "30d", "this_month"] as const
export type CampaignPeriod = (typeof CAMPAIGN_PERIODS)[number]

/** Filter name (also the query parameter) to the values it takes. Null: free text. */
type Filters = Record<string, readonly string[] | null>

/** `permission` is the one the list itself needs. Every list also takes `search`. */
export const OPS_LISTS: Record<OpsListKey, { title: string; permission: OpsPermission | "admin"; filters: Filters }> = {
  leads: { title: "Campaign leads", permission: "leads", filters: { search: null, status: LEAD_STATUSES, budget: BUDGET_RANGES } },
  fleet: { title: "Fleet partners", permission: "fleet", filters: { search: null, status: FLEET_STATUSES, city: CITIES } },
  drivers: {
    title: "Drivers",
    permission: "drivers",
    filters: { search: null, status: DRIVER_STATUSES, city: CITIES, vehicleType: VEHICLE_TYPES },
  },
  waitlist: { title: "Waitlist", permission: "waitlist", filters: { search: null } },
  media_kit: { title: "Media kit requests", permission: "media_kit", filters: { search: null } },
  campaigns: {
    title: "Campaigns",
    permission: "campaigns",
    filters: {
      search: null,
      status: CAMPAIGN_STATUSES,
      market: CAMPAIGN_MARKETS,
      period: CAMPAIGN_PERIODS,
      artworkChange: OPEN_CREATIVE_CHANGE_STATUSES,
      sort: ["oldest"],
    },
  },
  driver_applications: {
    title: "Driver applications",
    permission: "driver_applications",
    filters: { search: null, status: DRIVER_PROFILE_STATUSES },
  },
  advertiser_orgs: { title: "Advertiser organizations", permission: "campaigns", filters: { search: null } },
  safety: {
    title: "SOS reports",
    permission: "safety",
    filters: { search: null, status: SAFETY_INCIDENT_STATUSES, type: SAFETY_INCIDENT_TYPES, severity: SAFETY_SEVERITIES },
  },
  support: {
    title: "Support cases",
    permission: "support",
    filters: { search: null, status: SUPPORT_STATUSES, category: SUPPORT_CATEGORIES, assignedToClerkId: null },
  },
  announcements: { title: "Announcements", permission: "announcements", filters: { search: null } },
  activity: {
    title: "Activity",
    permission: "activity",
    filters: { search: null, entity_type: AUDIT_ENTITY_TYPES, action: AUDIT_ACTIONS, app: AUDIT_APPS, actor_email: null },
  },
  /** `type` is always needed: drivers and customers are two separate lists of people. */
  users: { title: "Users", permission: "admin", filters: { search: null, type: ["drivers", "customers"] } },
}

/** The filters in an address, a saved view or an export request: names to values. Never `page`. */
export const listFiltersSchema = z
  .record(z.string().min(1).max(40), z.string().trim().min(1).max(200))
  .refine((filters) => Object.keys(filters).length <= 12, "Too many filters")
export type ListFilters = z.infer<typeof listFiltersSchema>

/**
 * Splits filters into the ones this list still understands and the names of those it doesn't. An unknown value
 * must be dropped and named on screen: sent on, it would match nothing and read as "nothing waiting".
 */
export function readListFilters(list: OpsListKey, input: Record<string, string>): { filters: ListFilters; dropped: string[] } {
  const known = OPS_LISTS[list].filters
  const filters: ListFilters = {}
  const dropped: string[] = []
  for (const [name, value] of Object.entries(input)) {
    const allowed = Object.hasOwn(known, name) ? known[name] : undefined
    if (allowed === null || allowed?.includes(value)) filters[name] = value
    else dropped.push(name)
  }
  return { filters, dropped }
}

/* ---- Export every matching row ---- */

export const LIST_EXPORT_FORMATS = ["csv", "xlsx", "pdf"] as const
export type ListExportFormat = (typeof LIST_EXPORT_FORMATS)[number]

/** Over this, the API answers 413 and asks for narrower filters. */
export const LIST_EXPORT_MAX_ROWS: Record<ListExportFormat, number> = { csv: 10_000, xlsx: 10_000, pdf: 500 }

/** Refuses a filter the list doesn't know, so an export can't quietly cover more than the screen shows. */
export const listExportSchema = z
  .strictObject({ list: z.enum(OPS_LIST_KEYS), filters: listFiltersSchema.default({}), format: z.enum(LIST_EXPORT_FORMATS) })
  .superRefine((value, ctx) => {
    const { dropped } = readListFilters(value.list, value.filters)
    if (dropped.length > 0) {
      ctx.addIssue({ code: "custom", path: ["filters"], message: `These filters don't work here: ${dropped.join(", ")}` })
    }
    if (value.list === "users" && !value.filters.type) {
      ctx.addIssue({ code: "custom", path: ["filters"], message: "Choose drivers or customers" })
    }
  })
export type ListExportInput = z.input<typeof listExportSchema>

export type ListExportColumn<T> = { key: string; header: string; value: (row: T) => string | number | null }

type OpsListRows = {
  leads: LeadDto
  fleet: FleetPartnerDto
  drivers: DriverDto
  waitlist: WaitlistEntryDto
  media_kit: MediaKitRequestDto
  campaigns: CampaignListItemDto
  driver_applications: DriverApplicationListItemDto
  advertiser_orgs: OpsAdvertiserOrgListItemDto
  safety: SafetyIncidentDto
  support: SupportCaseDto
  announcements: AnnouncementDto
  activity: AuditEventDto
  users: PlatformUserDto
}
export type OpsListRow<K extends OpsListKey> = OpsListRows[K]

/** What goes in an export file. ID numbers, payout numbers and internal notes never belong here. */
export const LIST_EXPORT_COLUMNS: { [K in OpsListKey]: readonly ListExportColumn<OpsListRows[K]>[] } = {
  leads: [
    { key: "created_at", header: "Date", value: (r) => formatDateTime(r.created_at) },
    { key: "contact_name", header: "Contact", value: (r) => r.contact_name },
    { key: "company_name", header: "Company", value: (r) => r.company_name },
    { key: "email", header: "Email", value: (r) => r.email },
    { key: "budget_range", header: "Budget", value: (r) => r.budget_range },
    { key: "objective", header: "Objective", value: (r) => r.objective },
    { key: "status", header: "Status", value: (r) => r.status },
    { key: "additional_info", header: "Brief", value: (r) => r.additional_info },
  ],
  fleet: [
    { key: "created_at", header: "Date", value: (r) => formatDateTime(r.created_at) },
    { key: "company_name", header: "Company", value: (r) => r.company_name },
    { key: "primary_contact_name", header: "Contact", value: (r) => r.primary_contact_name },
    { key: "city", header: "City", value: (r) => r.city },
    { key: "fleet_size", header: "Size", value: (r) => r.fleet_size },
    { key: "ev_status", header: "EVs", value: (r) => r.ev_status },
    { key: "status", header: "Status", value: (r) => r.status },
  ],
  drivers: [
    { key: "created_at", header: "Date", value: (r) => formatDateTime(r.created_at) },
    { key: "name", header: "Name", value: (r) => r.name },
    { key: "phone", header: "Phone", value: (r) => r.phone },
    { key: "city", header: "City", value: (r) => r.city },
    { key: "vehicle_type", header: "Vehicle", value: (r) => r.vehicle_type },
    { key: "heard_about", header: "Source", value: (r) => r.heard_about },
    { key: "vehicle_ownership", header: "Ownership", value: (r) => r.vehicle_ownership },
    { key: "status", header: "Status", value: (r) => r.status },
  ],
  waitlist: [
    { key: "created_at", header: "Joined", value: (r) => formatDateTime(r.created_at) },
    { key: "email", header: "Email", value: (r) => r.email },
    { key: "source", header: "Source", value: (r) => r.source },
    { key: "persona", header: "Persona", value: (r) => r.persona },
  ],
  media_kit: [
    { key: "created_at", header: "Date", value: (r) => formatDateTime(r.created_at) },
    { key: "name", header: "Name", value: (r) => r.name },
    { key: "email", header: "Email", value: (r) => r.email },
    { key: "company", header: "Company", value: (r) => r.company },
  ],
  campaigns: [
    { key: "submitted", header: "Submitted", value: (r) => formatDateTime(r.submitted_at ?? r.created_at) },
    { key: "name", header: "Campaign", value: (r) => r.name },
    { key: "advertiser", header: "Advertiser", value: (r) => r.advertiser_org_name ?? r.contact_email },
    { key: "market", header: "Market", value: (r) => r.market },
    { key: "starts_on", header: "Starts", value: (r) => r.starts_on },
    { key: "ends_on", header: "Ends", value: (r) => r.ends_on },
    { key: "budget", header: "Budget (KES)", value: (r) => (r.budget_kes === null ? null : Number(r.budget_kes)) },
    { key: "creatives", header: "Creative", value: (r) => r.creative_count },
    { key: "artwork_change", header: "Artwork change", value: (r) => (r.artwork_change ? OPS_CREATIVE_CHANGE_LABELS[r.artwork_change] : null) },
    { key: "status", header: "Status", value: (r) => r.status },
    { key: "contact", header: "Contact", value: (r) => r.contact_email },
    { key: "format", header: "Format", value: (r) => formatLabel(r.format) },
  ],
  driver_applications: [
    { key: "submitted", header: "Submitted", value: (r) => formatDateTime(r.submitted_at ?? r.created_at) },
    { key: "name", header: "Name", value: (r) => r.full_name },
    { key: "phone", header: "Phone", value: (r) => r.phone },
    { key: "city", header: "City", value: (r) => r.city },
    { key: "status", header: "Status", value: (r) => r.status },
  ],
  advertiser_orgs: [
    { key: "name", header: "Name", value: (r) => r.name },
    { key: "members", header: "Members", value: (r) => r.memberCount },
    { key: "campaigns", header: "Campaigns", value: (r) => r.campaignCount },
    { key: "live", header: "Live campaigns", value: (r) => r.liveCampaignCount },
    { key: "wallet", header: "Wallet (KES)", value: (r) => r.walletBalanceKes },
    { key: "billingEmail", header: "Billing email", value: (r) => r.billingEmail },
    { key: "taxPin", header: "KRA PIN on file", value: (r) => (r.hasTaxPin ? "Yes" : "No") },
    { key: "activity", header: "Last activity", value: (r) => (r.lastActivityAt ? formatDateTime(r.lastActivityAt) : null) },
    { key: "created", header: "Created", value: (r) => formatDateTime(r.createdAt) },
  ],
  safety: [
    { key: "reported", header: "Reported", value: (r) => formatDateTime(r.created_at) },
    { key: "driver", header: "Driver", value: (r) => r.driver_name },
    { key: "phone", header: "Phone", value: (r) => r.driver_phone },
    { key: "type", header: "Type", value: (r) => formatLabel(r.type) },
    { key: "severity", header: "Severity", value: (r) => formatLabel(r.severity) },
    { key: "status", header: "Status", value: (r) => formatLabel(r.status) },
    { key: "description", header: "Description", value: (r) => r.description },
    { key: "place", header: "Place given", value: (r) => r.reported_place ?? null },
    { key: "logged_by", header: "Logged by", value: (r) => r.logged_by_name ?? null },
    { key: "escalation", header: "Escalated", value: (r) => escalationNote(r) },
  ],
  support: [
    { key: "opened", header: "Opened", value: (r) => formatDateTime(r.created_at) },
    { key: "subject", header: "Subject", value: (r) => r.subject },
    { key: "contact", header: "Contact", value: (r) => r.contact_name },
    { key: "email", header: "Email", value: (r) => r.contact_email },
    { key: "category", header: "Category", value: (r) => formatLabel(r.category) },
    { key: "priority", header: "Priority", value: (r) => formatLabel(r.priority) },
    { key: "status", header: "Status", value: (r) => formatLabel(r.status) },
    { key: "assignee", header: "Assignee", value: (r) => r.assigned_to_email },
  ],
  announcements: [
    { key: "sent", header: "Sent", value: (r) => formatDateTime(r.created_at) },
    { key: "title", header: "Title", value: (r) => r.title },
    { key: "category", header: "Category", value: (r) => r.category },
    { key: "audience", header: "Audience", value: (r) => describeAudience(r) },
    { key: "delivered", header: "Delivered", value: (r) => `${r.delivered_count}/${r.target_count}` },
    { key: "status", header: "Status", value: (r) => (r.deleted_at ? "deleted" : r.status) },
    { key: "sentBy", header: "Sent by", value: (r) => r.sent_by_email },
  ],
  activity: [
    { key: "when", header: "When", value: (r) => formatDateTime(r.created_at) },
    { key: "actor", header: "Actor", value: (r) => r.actor_email ?? formatLabel(r.actor_type) },
    { key: "app", header: "App", value: (r) => r.app },
    { key: "action", header: "Action", value: (r) => formatLabel(r.action) },
    { key: "entity", header: "Entity", value: (r) => `${auditEntityLabel(r.entity_type)}${r.entity_id ? ` #${r.entity_id}` : ""}` },
    { key: "summary", header: "Summary", value: (r) => r.summary },
  ],
  users: [
    { key: "name", header: "Name", value: (r) => r.name },
    { key: "company", header: "Company", value: (r) => r.company },
    { key: "email", header: "Email", value: (r) => r.email },
    { key: "phone", header: "Phone", value: (r) => r.phone },
    { key: "joined", header: "Joined", value: (r) => formatDateTime(r.createdAt) },
    // Our own block comes first, as on the screens: the sign-in service still calls somebody we suspended "active".
    { key: "status", header: "Status", value: (r) => (r.restriction ? RESTRICTION_LABELS[r.restriction] : r.status) },
  ],
}
