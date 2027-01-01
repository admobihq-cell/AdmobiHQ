import type { LinkedCampaignMode } from "./campaign-copies"
import type { CampaignFeedbackDto } from "./campaign-feedback"
import type { StageColumn } from "./campaign-phase"
import type { CreativeChangeDto, OpenCreativeChangeStatus } from "./creative-changes"
import type { CampaignFlightPhase, DateRangeKey } from "./enums"
import type { CampaignPeriod } from "./ops-lists"
import type { PaginationParams } from "./schemas"

export type { CampaignFlightPhase, DateRangeKey, PaginationParams }

export type PaginatedResponse<T> = {
  items: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export type ApiErrorResponse = {
  error: string
  issues?: unknown
}

export type SuccessResponse = {
  success: true
}

export type BulkResponse = {
  success: true
  count: number
}

export type LeadDto = {
  id: number
  contact_name: string
  email: string
  company_name: string
  phone: string | null
  audience: string
  cities: string[]
  ad_formats: string[]
  duration: string | null
  budget_range: string | null
  campaign_start_date: string | null
  objective: string | null
  industry: string | null
  creative_status: string | null
  target_audience: string | null
  additional_info: string | null
  status: string | null
  created_at: string
  updated_at: string
}

export type FleetPartnerDto = {
  id: number
  email: string
  company_name: string
  primary_contact_name: string
  phone: string
  city: string
  fleet_types: string[]
  fleet_size: string | null
  vehicles_active: string | null
  notes: string | null
  status: string | null
  taxi_count: string | null
  bike_count: string | null
  operating_cities: string[]
  ev_status: string | null
  created_at: string
  updated_at: string
}

export type DriverDto = {
  id: number
  name: string
  phone: string
  email: string | null
  city: string
  vehicle_type: string | null
  days_per_week: string | null
  heard_about: string | null
  status: string | null
  notes: string | null
  vehicle_make_model: string | null
  vehicle_year: string | null
  vehicle_ownership: string | null
  routes_areas: string | null
  hours_per_day: string | null
  platforms: string[]
  applicant_message: string | null
  created_at: string
  updated_at: string
}

export type DriverDocumentDto = {
  id: number
  type: string
  content_type: string
  size_bytes: number
  original_filename: string | null
  created_at: string
}

export type DriverProfileDto = {
  id: number
  /** Ops only: opens their page under Users. */
  clerk_user_id?: string
  full_name: string | null
  phone: string | null
  city: string | null
  national_id_number: string | null
  kra_pin: string | null
  payout_method: string | null
  payout_mpesa_msisdn: string | null
  payout_bank_name: string | null
  /** Paystack bank code; set by the bank picker alongside the name. */
  payout_bank_code: string | null
  payout_bank_account: string | null
  status: string
  submitted_at: string | null
  reviewed_at: string | null
  rejection_reason: string | null
  created_at: string
  updated_at: string
  documents: DriverDocumentDto[]
}

export type DriverNotificationDto = {
  id: number
  type: string
  title: string
  body: string
  /** A holiday greeting's picture. Left out by an older API. */
  image_url?: string | null
  image_alt?: string | null
  read_at: string | null
  created_at: string
}

/** Advertiser-side counterpart to DriverNotificationDto. `href` is the deep
 * link both the web inbox row and the Expo notification tap handler use. */
export type CustomerNotificationDto = {
  id: number
  type: string
  title: string
  body: string
  href: string | null
  /** A holiday greeting's picture. Left out by an older API. */
  image_url?: string | null
  image_alt?: string | null
  read_at: string | null
  created_at: string
}

export type CampaignCreativeDto = {
  /** The attachment's id — what the creative routes key on. */
  id: number
  /** The library file behind this attachment. The same file can be attached
   * to other campaigns. */
  media_asset_id: number
  /** The file's name in the Media Library. */
  name: string
  /** "image" | "video" — mirrors Cloudinary's resource_type. */
  resource_type: string
  content_type: string
  size_bytes: number
  width: number | null
  height: number | null
  /** Decimal in the DB, so it crosses the wire as a string. */
  duration_seconds: string | null
  original_filename: string | null
  slot: string
  created_at: string
}

/** A file in an advertiser org's Media Library. */
export type MediaAssetDto = {
  id: number
  name: string
  /** "image" | "video" — mirrors Cloudinary's resource_type. */
  resource_type: string
  content_type: string
  size_bytes: number
  width: number | null
  height: number | null
  /** Decimal in the DB, so it crosses the wire as a string. */
  duration_seconds: string | null
  original_filename: string | null
  /** "ready" | "invalid" — about the file itself, not about any one panel. */
  status: string
  source: string
  /** Null when the file sits in no folder. */
  folder_id: number | null
  /** Whether the person asking starred it. Set by the list route; false
   * elsewhere. */
  starred: boolean
  /** Whoever uploaded it, for the library's "by" line. Set by the list route;
   * null elsewhere, or when their account can't be read. */
  created_by_name: string | null
  created_at: string
  /** Campaigns this file is attached to. Drives "used in N campaigns" and
   * explains why a delete was refused. */
  campaigns: { id: number; name: string }[]
}

/** A signed upload: POST `fields` plus the file (as `file`, last) to
 * `uploadUrl`, then register `uploadId` with the API. */
export type MediaUploadTicketDto = {
  uploadId: string
  resourceType: "image" | "video"
  uploadUrl: string
  fields: Record<string, string>
}

/** A folder in an org's Media Manager, with what's in it. */
export type MediaFolderDto = {
  id: number
  name: string
  file_count: number
  size_bytes: number
  /** The later of the folder's own change and its newest file's. */
  updated_at: string
}

export type CampaignDto = {
  id: number
  name: string
  /** Advertiser's company, resolved from AdvertiserOrg (via org_id) at read
   * time so ops knows who they're reviewing for. Only the ops routes populate
   * it; customer-facing routes leave it null. */
  company_name: string | null
  /** Advertiser org FK — ops routes populate so reviewers can open the org
   * page; customer-facing routes leave it null. */
  org_id: number | null
  objective: string | null
  market: string | null
  corridors: string | null
  format: string
  notes: string | null
  /** Decimal in the DB, so it crosses the wire as a string. */
  budget_kes: string | null
  /** Ad length in seconds; null on campaigns made before slots. */
  slot_seconds: number | null
  /** ", "-joined times of day; null means all of them. */
  dayparts: string | null
  bikes: number | null
  bike_sides: number | null
  /** Plays booked across the flight; null when nothing is booked yet. */
  plays_booked: number | null
  /** `YYYY-MM-DD`, or null when unscheduled. */
  starts_on: string | null
  ends_on: string | null
  status: string
  /** Derived from status + dates at read time, never stored. */
  flight_phase: CampaignFlightPhase
  submitted_at: string | null
  reviewed_at: string | null
  /** Set when the budget was paid for and held. The budget is locked while set. */
  funded_at: string | null
  /** Advertiser-visible review note, shown verbatim. */
  review_reason: string | null
  /** Ops booked it for a customer who called or emailed. */
  booked_by_ops: boolean
  contact_name: string | null
  contact_email: string | null
  contact_phone: string | null
  /** Org member who authored the campaign, resolved from Campaign.clerk_user_id.
   * Null for pre-org campaigns and when the identity can't be resolved. */
  created_by_name: string | null
  created_at: string
  updated_at: string
  creatives: CampaignCreativeDto[]
  /** Artwork changes, newest first. At most one is open. */
  creative_changes?: CreativeChangeDto[]
  /** The first campaign of the group this one extends or adds budget to. */
  continues?: { id: number; name: string; status: string; mode: LinkedCampaignMode } | null
  /** Campaigns that extend or add budget to this one. Warn before cancelling it while one is running. */
  continued_by?: { id: number; name: string; phase: CampaignFlightPhase }[]
}

/** What ops gets for one campaign. The extra fields must never reach a customer route. */
export type OpsCampaignDto = CampaignDto & {
  /** An approved campaign with exactly this artwork, to make the review quicker. */
  same_artwork_as?: { id: number; name: string } | null
  /** Then it can't be approved, and one that is unapproved can't be approved again until the suspension is lifted. */
  org_suspended?: boolean
  /** Answers to the feedback request. */
  feedback?: CampaignFeedbackDto[]
}

/** Flattened row shape for the ops campaigns list table — the detail view
 * fetches the full CampaignDto separately. Mirrors
 * DriverApplicationListItemDto. */
export type CampaignListItemDto = {
  id: number
  name: string
  contact_email: string | null
  advertiser_org_name: string | null
  market: string | null
  format: string
  budget_kes: string | null
  starts_on: string | null
  ends_on: string | null
  status: string
  flight_phase: CampaignFlightPhase
  creative_count: number
  submitted_at: string | null
  created_at: string
  /** Set when the budget was paid for and held. */
  funded_at: string | null
  /** An open artwork change: waiting for review, or approved and waiting to be loaded. */
  artwork_change?: OpenCreativeChangeStatus | null
  /** Set when it extends or adds budget to another campaign. */
  continues_campaign_id?: number | null
  /** It adds budget to a campaign that still exists. */
  adds_budget?: boolean
  /** Its organization is suspended, so it can't be approved. */
  org_suspended?: boolean
}

export type CampaignListQueryParams = Partial<PaginationParams> & {
  status?: string
  /** Runs in this area, alone or among others. */
  market?: string
  /** When it was submitted. */
  period?: CampaignPeriod
  artworkChange?: OpenCreativeChangeStatus
  /** `oldest` is the review queue: budget being added to a campaign, then the longest wait. Otherwise newest first. */
  sort?: "oldest"
}

/** One card on the ops campaigns board: the list row plus who decided and whether it's paid. */
export type CampaignBoardItemDto = CampaignListItemDto & {
  reviewed_at: string | null
  reviewed_by_email: string | null
  review_reason: string | null
}

/** Every stage but draft, each capped, with the true per-column total. */
export type CampaignBoardDto = { columns: StageColumn<CampaignBoardItemDto>[] }

/** Flattened row shape for the ops driver-applications list table — the
 * detail view fetches the full DriverProfileDto separately. */
export type DriverApplicationListItemDto = {
  id: number
  full_name: string | null
  phone: string | null
  city: string | null
  status: string
  submitted_at: string | null
  created_at: string
}

export type WaitlistEntryDto = {
  id: number
  email: string
  source: string | null
  name: string | null
  persona: string | null
  created_at: string
  updated_at: string
}

export type MediaKitRequestDto = {
  id: number
  name: string
  email: string
  company: string | null
  role: string | null
  use_case: string | null
  created_at: string
  updated_at: string
}

export type PlatformFlagDto = {
  key: string
  enabled: boolean
  /** When it was first switched on, and never changed after. */
  first_enabled_at?: string | null
  updated_by_email: string | null
  updated_at: string
}

/** Shape of GET /v1/public/config — every app polls this, so it stays a flat
 * key/boolean map rather than the full PlatformFlagDto list ops edits. */
export type PublicConfigDto = {
  flags: Record<string, boolean>
}

export type NamedCount = {
  name: string
  value: number
}

export type OverviewStatsDto = {
  totals: {
    all: number
    leads: number
    fleet: number
    drivers: number
    waitlist: number
    mediaKit: number
  }
  byType: NamedCount[]
  budgetMix: NamedCount[]
  driversByCity: NamedCount[]
  fleetByCity: NamedCount[]
  driversByHeard: NamedCount[]
}

export type TimelinePointDto = {
  day: string
  count: number
}

export type ContentStatsDto = {
  blog: { total: number; published: number; draft: number }
  help: { total: number; published: number; draft: number }
  media: { total: number; totalSize: number }
  recentDrafts: Array<{
    id: number
    title: string
    type: string
    updatedAt: string
  }>
}

export type StatsResponseDto = {
  overview: OverviewStatsDto
  timeline: TimelinePointDto[]
  content: ContentStatsDto | null
}

export type AnnouncementDto = {
  id: number
  title: string
  body: string
  category: string
  image_url: string | null
  /** What the picture shows. Null on messages from before the picture library. */
  image_alt?: string | null
  sent_by_email: string
  target_apps: string[]
  target_count: number
  delivered_count: number
  invalid_count: number
  status: string
  created_at: string
  deleted_at: string | null
  deleted_by_email: string | null
  /** Outreach to organizations; absent on rows from before it existed. */
  audience?: string
  org_ids?: number[]
  member_scope?: string | null
  channels?: string[]
  email_sent_count?: number
  email_failed_count?: number
}

export type AuditEventDto = {
  id: number
  app: string
  actor_type: string
  actor_user_id: string | null
  actor_email: string | null
  action: string
  entity_type: string
  entity_id: string | null
  summary: string
  metadata: Record<string, unknown> | null
  created_at: string
}

export type SupportLink = {
  type: import("./enums").SupportLinkType
  id: number
  label: string
  /** Shown in the picker only, never stored. */
  hint?: string
}

export type SupportCaseDto = {
  related?: Omit<SupportLink, "hint"> | null
  id: number
  customer_id: number | null
  subject: string
  category: string
  status: string
  priority: string
  channel: string
  contact_name: string
  contact_email: string
  contact_phone: string | null
  assigned_to_clerk_id: string | null
  assigned_to_email: string | null
  created_at: string
  updated_at: string
}

export type SupportMessageDto = {
  id: number
  author_type: string
  author_email: string | null
  author_clerk_id: string | null
  body: string
  internal_note: boolean
  created_at: string
}

export type SupportCaseDetailDto = SupportCaseDto & { messages: SupportMessageDto[] }

export type SupportListQueryParams = Partial<PaginationParams> & {
  status?: string
  category?: string
  assignedToClerkId?: string
}

export type AuditListQueryParams = Partial<PaginationParams> & {
  entity_type?: string
  actor_email?: string
  app?: string
  action?: string
}

export type ListQueryParams = Partial<PaginationParams> & {
  budget?: string
  status?: string
  city?: string
  vehicleType?: string
}

// ---------------------------------------------------------------------------
// Driver SOS / safety incidents
// ---------------------------------------------------------------------------

/** Deliberately carries no cloudinary_public_id — the private id and every
 *  signed URL stay server-side; clients address a photo by this row id only. */
export type SafetyIncidentPhotoDto = {
  id: number
  content_type: string
  created_at: string
}

export type SafetyIncidentUpdateDto = {
  id: number
  author_type: "driver" | "ops" | "system"
  author_email: string | null
  body: string
  internal_note: boolean
  created_at: string
}

/** For ops. A driver gets DriverSafetyIncidentDto. */
export type SafetyIncidentDto = {
  id: number
  driver_name: string | null
  driver_phone: string | null
  type: string
  severity: string
  status: string
  description: string | null
  reported_lat: number | null
  reported_lng: number | null
  reported_accuracy_m: number | null
  last_lat: number | null
  last_lng: number | null
  last_location_at: string | null
  acknowledged_at: string | null
  acknowledged_by_email: string | null
  resolved_at: string | null
  resolved_by_email: string | null
  resolution: string | null
  /** Where the caller said they were, when ops logged it. */
  reported_place?: string | null
  /** Who logged it for a driver who phoned. */
  logged_by_name?: string | null
  /** False when the driver has no account, so a reply would reach nobody. */
  has_account?: boolean
  /** When nobody had answered and every ops phone rang again. */
  escalated_at?: string | null
  /** When nobody had still answered and every ops admin was alerted. */
  admins_alerted_at?: string | null
  photo_count: number
  created_at: string
  updated_at: string
}

export type SafetyIncidentDetailDto = SafetyIncidentDto & {
  updates: SafetyIncidentUpdateDto[]
  photos: SafetyIncidentPhotoDto[]
}

/** What a driver sees of their own report: no staff emails or names, and nothing about escalation. */
export type DriverSafetyIncidentDto = Omit<
  SafetyIncidentDto,
  "acknowledged_by_email" | "resolved_by_email" | "logged_by_name" | "has_account" | "escalated_at" | "admins_alerted_at"
>
export type DriverSafetyIncidentUpdateDto = Omit<SafetyIncidentUpdateDto, "author_email">
export type DriverSafetyIncidentDetailDto = DriverSafetyIncidentDto & {
  updates: DriverSafetyIncidentUpdateDto[]
  photos: SafetyIncidentPhotoDto[]
}

export type SafetyListQueryParams = Partial<PaginationParams> & {
  status?: string
  type?: string
  severity?: string
}

/** GET /v1/driver/payouts — the signed-in driver's own payouts, newest first. */
export type DriverPayoutDto = {
  id: number
  /** `YYYY-MM`: the month the payout covers. */
  periodMonth: string
  amountKes: number
  /** pending | processing | settled | failed | reversed */
  status: string
  paidAt: string | null
}

export type DriverPayoutsDto = {
  items: DriverPayoutDto[]
  summary: {
    lastPayout: { amountKes: number; paidAt: string } | null
    /** Settled this Nairobi calendar year. */
    paidThisYearKes: number
    /** Saved or being sent, not yet settled. */
    pendingKes: number
  }
}
