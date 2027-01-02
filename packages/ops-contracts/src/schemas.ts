import { z } from "zod"

import { normalizeMpesaNumber } from "./driver-payouts"

import {
  AD_FORMATS,
  ANNOUNCEMENT_CATEGORIES,
  ANNOUNCEMENT_TARGET_APPS,
  BUDGET_RANGES,
  CAMPAIGN_FORMATS,
  CAMPAIGN_MARKETS,
  CAMPAIGN_OBJECTIVES,
  CITIES,
  CREATIVE_STATUS,
  DATE_RANGE_KEYS,
  DAYS_PER_WEEK,
  DRIVER_DOCUMENT_TYPES,
  DRIVER_PAYOUT_METHODS,
  DRIVER_STATUSES,
  FLEET_EV_STATUS,
  FLEET_STATUSES,
  FLEET_TYPES,
  HEARD_ABOUT,
  HOURS_PER_DAY,
  LEAD_CITIES,
  LEAD_STATUSES,
  OPS_PERMISSIONS,
  PLATFORM_FLAG_KEYS,
  RIDEHAIL_PLATFORMS,
  SAFETY_INCIDENT_STATUSES,
  SAFETY_INCIDENT_TYPES,
  SAFETY_SEVERITIES,
  SUPPORT_CATEGORIES,
  SUPPORT_LINK_TYPES,
  SUPPORT_CHANNELS,
  SUPPORT_PRIORITIES,
  SUPPORT_STATUSES,
  VEHICLE_OWNERSHIP,
  VEHICLE_TYPES,
  VEHICLES_ACTIVE,
  WAITLIST_PERSONA,
  splitCampaignList,
} from "./enums"
import { DAYPARTS, SPEND_CATEGORIES, WALLET_TRANSACTION_KINDS } from "./analytics"
import { CREATIVE_SLOTS } from "./creative-specs"
import { slotLengthOptions } from "./pricing"

/** An edit: every field may be left out (kept as it is), and the `clearable` ones may be `null` (emptied). */
function updateSchemaOf<T extends z.ZodRawShape, K extends keyof T & string>(schema: z.ZodObject<T>, clearable: readonly K[]) {
  const nullable = Object.fromEntries(clearable.map((key) => [key, (schema.shape[key] as unknown as z.ZodType).nullable()]))
  return schema.partial().extend(nullable as unknown as { [P in K]: z.ZodOptional<z.ZodNullable<T[P]>> })
}

export const leadCreateSchema = z.object({
  contact_name: z.string().trim().min(1),
  email: z.string().trim().email(),
  company_name: z.string().trim().min(1),
  phone: z.string().trim().optional(),
  cities: z.array(z.enum(LEAD_CITIES)).default([]),
  ad_formats: z.array(z.enum(AD_FORMATS)).default([]),
  duration: z.string().optional(),
  budget_range: z.enum(BUDGET_RANGES).optional(),
  additional_info: z.string().optional(),
  status: z.enum(LEAD_STATUSES).optional(),
  objective: z.enum(CAMPAIGN_OBJECTIVES).optional(),
  industry: z.string().optional(),
  creative_status: z.enum(CREATIVE_STATUS).optional(),
  target_audience: z.string().optional(),
})

export const leadUpdateSchema = updateSchemaOf(
  // Without their defaults: a default still applies under `.partial()`, so changing only the status would empty both lists.
  leadCreateSchema.extend({
    cities: z.array(z.enum(LEAD_CITIES)).optional(),
    ad_formats: z.array(z.enum(AD_FORMATS)).optional(),
  }),
  ["phone", "duration", "budget_range", "additional_info", "objective", "industry", "creative_status", "target_audience"],
)

export const fleetCreateSchema = z.object({
  email: z.string().trim().email(),
  company_name: z.string().trim().min(1),
  primary_contact_name: z.string().trim().min(1),
  phone: z.string().trim().min(1),
  city: z.enum(CITIES),
  fleet_types: z.array(z.enum(FLEET_TYPES)).min(1, "Select at least one fleet type."),
  fleet_size: z.string().optional(),
  vehicles_active: z.enum(VEHICLES_ACTIVE).optional(),
  notes: z.string().optional(),
  status: z.enum(FLEET_STATUSES).optional(),
  taxi_count: z.string().optional(),
  bike_count: z.string().optional(),
  operating_cities: z.array(z.enum(CITIES)).optional(),
  ev_status: z.enum(FLEET_EV_STATUS).optional(),
})

export const fleetUpdateSchema = updateSchemaOf(fleetCreateSchema, [
  "fleet_size", "vehicles_active", "notes", "taxi_count", "bike_count", "ev_status",
])

export const driverCreateSchema = z.object({
  name: z.string().trim().min(1),
  phone: z.string().trim().min(1),
  email: z.string().trim().email().optional().or(z.literal("")),
  city: z.enum(CITIES),
  vehicle_type: z.enum(VEHICLE_TYPES).optional(),
  days_per_week: z.enum(DAYS_PER_WEEK).optional(),
  heard_about: z.enum(HEARD_ABOUT).optional(),
  status: z.enum(DRIVER_STATUSES).optional(),
  notes: z.string().optional(),
  vehicle_make_model: z.string().optional(),
  vehicle_year: z.string().optional(),
  vehicle_ownership: z.enum(VEHICLE_OWNERSHIP).optional(),
  routes_areas: z.string().optional(),
  hours_per_day: z.enum(HOURS_PER_DAY).optional(),
  platforms: z.array(z.enum(RIDEHAIL_PLATFORMS)).optional(),
  applicant_message: z.string().optional(),
})

export const driverUpdateSchema = updateSchemaOf(driverCreateSchema, [
  "email", "vehicle_type", "days_per_week", "heard_about", "notes", "vehicle_make_model", "vehicle_year",
  "vehicle_ownership", "routes_areas", "hours_per_day", "applicant_message",
])

export const waitlistCreateSchema = z.object({
  email: z.string().trim().email(),
  source: z.string().optional(),
  name: z.string().optional(),
  persona: z.enum(WAITLIST_PERSONA).optional(),
})

export const waitlistUpdateSchema = updateSchemaOf(waitlistCreateSchema, ["source", "name", "persona"])

export const mediaKitCreateSchema = z.object({
  name: z.string().trim().min(1),
  email: z.string().trim().email(),
  company: z.string().optional(),
  role: z.string().optional(),
  use_case: z.string().optional(),
})

export const mediaKitUpdateSchema = updateSchemaOf(mediaKitCreateSchema, ["company", "role", "use_case"])

export const platformFlagUpdateSchema = z.object({
  key: z.enum(PLATFORM_FLAG_KEYS),
  enabled: z.boolean(),
})

const bulkIdsSchema = z.object({
  ids: z.array(z.number().int().positive()).min(1),
})

export const bulkDeleteSchema = bulkIdsSchema.extend({
  action: z.literal("delete"),
})

export const leadBulkSchema = z.discriminatedUnion("action", [
  bulkDeleteSchema,
  bulkIdsSchema.extend({
    action: z.literal("updateStatus"),
    status: z.enum(LEAD_STATUSES),
  }),
])

export const driverBulkSchema = z.discriminatedUnion("action", [
  bulkDeleteSchema,
  bulkIdsSchema.extend({
    action: z.literal("updateStatus"),
    status: z.enum(DRIVER_STATUSES),
  }),
])

export const fleetBulkSchema = z.discriminatedUnion("action", [
  bulkDeleteSchema,
  bulkIdsSchema.extend({
    action: z.literal("updateStatus"),
    status: z.enum(FLEET_STATUSES),
  }),
])

export const waitlistBulkSchema = bulkDeleteSchema

export const mediaKitBulkSchema = bulkDeleteSchema

/** Partial by design — the profile-setup stepper autosaves one step's fields
 * at a time via PATCH, not one final submit. See driverProfileSubmitSchema. */
export const driverProfileUpdateSchema = z.object({
  full_name: z.string().trim().min(1).optional(),
  phone: z.string().trim().min(1).optional(),
  city: z.string().trim().min(1).optional(),
  national_id_number: z.string().trim().min(1).optional(),
  kra_pin: z.string().trim().min(1).optional(),
  payout_method: z.enum(DRIVER_PAYOUT_METHODS).optional(),
  payout_mpesa_msisdn: z.string().trim().min(1).optional(),
  payout_bank_name: z.string().trim().min(1).optional(),
  payout_bank_account: z.string().trim().min(1).optional(),
  /** Paystack bank code, picked from GET /v1/driver/payout-banks with the bank name. */
  payout_bank_code: z.string().trim().min(1).max(20).optional(),
})

/**
 * An approved driver's new payout destination (PATCH /v1/driver/payout-details). Always a whole
 * destination, because nobody reviews it afterwards. The bank's name comes from its code on the server,
 * so the two can never disagree.
 */
export const driverPayoutDetailsSchema = z.discriminatedUnion("payout_method", [
  z.strictObject({
    payout_method: z.literal("mpesa"),
    payout_mpesa_msisdn: z.string().transform((value, ctx) => {
      const number = normalizeMpesaNumber(value)
      if (!number) ctx.addIssue({ code: "custom", message: "Enter a Kenyan M-Pesa number, like 0712 345 678" })
      return number ?? z.NEVER
    }),
  }),
  z.strictObject({
    payout_method: z.literal("bank"),
    payout_bank_code: z.string().trim().min(1, "Pick your bank from the list").max(20),
    payout_bank_account: z
      .string()
      .transform((value) => value.replace(/[\s-]/g, ""))
      .pipe(z.string().regex(/^\d{5,20}$/, "Enter your account number, digits only")),
  }),
])

export const driverDocumentTypeSchema = z.enum(DRIVER_DOCUMENT_TYPES)

export const driverProfileReviewSchema = z.object({
  decision: z.enum(["approved", "rejected", "changes_requested"]),
  reason: z.string().trim().min(1).max(2000).optional(),
})

/** `YYYY-MM-DD`. Flight windows are whole days in a single market (Kenya,
 * UTC+3, no DST), so a day string beats a timestamp: no timezone can shift a
 * campaign's start across midnight. */
const dayIsoSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a YYYY-MM-DD date")

export const campaignFieldsSchema = z.object({
  name: z.string().trim().min(1).max(120),
  // One or more objectives, ", "-joined (see splitCampaignList). Every entry
  // must be a known objective so the spend report can't grow junk buckets.
  objective: z
    .string()
    .trim()
    .max(120)
    .refine(
      (value) =>
        splitCampaignList(value).length > 0 &&
        splitCampaignList(value).every((item) =>
          (CAMPAIGN_OBJECTIVES as readonly string[]).includes(item),
        ),
      "Pick from the listed objectives",
    )
    .optional(),
  market: z.string().trim().min(1).max(120).optional(),
  corridors: z.string().trim().max(2000).optional(),
  format: z.enum(CAMPAIGN_FORMATS).optional(),
  notes: z.string().trim().max(2000).optional(),
  budget_kes: z.coerce.number().positive().max(1_000_000_000).optional(),
  /** Ad length, times of day (", "-joined like market) and bikes. The API works out the plays itself. */
  slot_seconds: z
    .number()
    .int()
    .refine((value) => slotLengthOptions.some((option) => option.seconds === value), "Pick a listed ad length")
    .optional(),
  dayparts: z
    .string()
    .trim()
    .max(60)
    .refine((value) => {
      const items = splitCampaignList(value)
      return items.length > 0 && items.every((item) => (DAYPARTS as readonly string[]).includes(item))
    }, "Pick from the listed times of day")
    .optional(),
  bikes: z.number().int().min(1).max(500).optional(),
  bike_sides: z.number().int().min(1).max(3).optional(),
  starts_on: dayIsoSchema.optional(),
  ends_on: dayIsoSchema.optional(),
  contact_name: z.string().trim().max(120).optional(),
  contact_email: z.string().trim().email().optional(),
  contact_phone: z.string().trim().max(40).optional(),
})

/** Day strings sort lexicographically, so a plain string compare is a correct
 * date compare here — no Date parsing needed. */
export function flightWindowIsOrdered(data: { starts_on?: string | null; ends_on?: string | null }): boolean {
  if (!data.starts_on || !data.ends_on) return true
  return data.ends_on >= data.starts_on
}

// Not `as const` — Zod's refine wants a mutable `path` array.
export const FLIGHT_WINDOW_ISSUE = {
  message: "The flight can't end before it starts",
  path: ["ends_on"],
}

export const campaignCreateSchema = campaignFieldsSchema.refine(
  flightWindowIsOrdered,
  FLIGHT_WINDOW_ISSUE,
)

/** Every field optional — the campaign wizard PATCHes one step at a time, so
 * a partial body is the normal case, not a degenerate one. A missing field is
 * left alone; `null` clears one the advertiser emptied. */
export const campaignUpdateSchema = campaignFieldsSchema
  .partial()
  .extend({
    objective: campaignFieldsSchema.shape.objective.nullable(),
    market: campaignFieldsSchema.shape.market.nullable(),
    budget_kes: campaignFieldsSchema.shape.budget_kes.nullable(),
    dayparts: campaignFieldsSchema.shape.dayparts.nullable(),
    bikes: campaignFieldsSchema.shape.bikes.nullable(),
    bike_sides: campaignFieldsSchema.shape.bike_sides.nullable(),
    starts_on: campaignFieldsSchema.shape.starts_on.nullable(),
    ends_on: campaignFieldsSchema.shape.ends_on.nullable(),
  })
  .refine(flightWindowIsOrdered, FLIGHT_WINDOW_ISSUE)

/** Hours all screens together spend in an area in one period. Null clears it, so the area stops
 * being limited; 0 means nothing is for sale there. 500 screens x 8 hours is the ceiling. */
export const areaCapacityUpdateSchema = z.object({
  cells: z
    .array(
      z.object({
        market: z.enum(CAMPAIGN_MARKETS),
        daypart: z.enum(DAYPARTS),
        screen_hours: z.number().min(0).max(4_000).nullable(),
      }),
    )
    .min(1)
    .max(CAMPAIGN_MARKETS.length * DAYPARTS.length),
})

/** Mirrors driverProfileReviewSchema. `reason` is optional here and required
 * by the route for any non-approve decision — the same split the driver
 * review route uses, so the 400 can name which decision needed it. */
export const campaignReviewSchema = z.object({
  decision: z.enum(["approved", "rejected", "changes_requested"]),
  reason: z.string().trim().min(1).max(2000).optional(),
})

/** Bulk approve/reject from a review queue (campaigns, driver applications).
 * Capped at 100 ids — the largest page size — since every row sends an email.
 * Only approve/reject: request-changes and walk-backs stay one at a time. */
export const bulkReviewSchema = z
  .object({
    ids: z.array(z.number().int().positive()).min(1).max(100),
    decision: z.enum(["approved", "rejected"]),
    reason: z.string().trim().min(1).max(2000).optional(),
  })
  .refine((b) => b.decision === "approved" || !!b.reason, {
    message: "A reason is required to reject",
    path: ["reason"],
  })

export type BulkReviewInput = z.infer<typeof bulkReviewSchema>

/** `code` on a refused approval when the organization is suspended. */
export const ORG_SUSPENDED_CODE = "org_suspended"

export type BulkReviewResult = {
  updated: number[]
  skipped: { id: number; error: string; code?: typeof ORG_SUSPENDED_CODE }[]
}

export const campaignCreativeSlotSchema = z.enum(CREATIVE_SLOTS)

/** Attaches a file already in the Media Library to a campaign. */
export const campaignCreativeAttachSchema = z.object({
  mediaAssetId: z.number().int().positive(),
  slot: campaignCreativeSlotSchema.default("all"),
})

/** Asks for a signed upload. Files go straight from the client to storage,
 * because Vercel refuses a function request body over 4.5MB. The type and
 * size are checked here so a bad file is refused before it's sent; the stored
 * file is checked again when it's registered. Size is optional because a
 * phone's picker doesn't always know it. */
export const mediaUploadTicketRequestSchema = z.object({
  contentType: z.string().min(1),
  sizeBytes: z.number().int().nonnegative().optional(),
})

/** A file the client has finished uploading with a ticket. */
export const directUploadSchema = z.object({
  uploadId: z.string().uuid(),
  resourceType: z.enum(["image", "video"]),
  filename: z.string().max(255).optional(),
})

/** Registers a direct upload in the Media Library. */
export const mediaAssetRegisterSchema = directUploadSchema.extend({
  folderId: z.number().int().positive().nullable().optional(),
})

/** Registers a direct upload and attaches it to a campaign. */
export const campaignCreativeUploadSchema = directUploadSchema.extend({
  slot: campaignCreativeSlotSchema.default("all"),
})

export const MEDIA_ASSET_NAME_MAX = 120

/** Rename a file, move it (`folderId` null takes it out of any folder), or both. */
export const mediaAssetUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(MEDIA_ASSET_NAME_MAX).optional(),
    folderId: z.number().int().positive().nullable().optional(),
  })
  .refine((value) => value.name !== undefined || value.folderId !== undefined, {
    message: "Nothing to update",
  })

export const MEDIA_FOLDER_NAME_MAX = 60

export const mediaFolderNameSchema = z.object({
  name: z.string().trim().min(1).max(MEDIA_FOLDER_NAME_MAX),
})

export const paginationSchema = z.object({
  // A value that makes no sense falls back to the default: the list routes parse the query string with
  // this directly, so throwing would answer 500 to a mistyped link.
  page: z.coerce.number().int().min(1).max(1_000_000).default(1).catch(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20).catch(20),
  search: z.string().optional(),
  sortBy: z.string().optional(),
  sortDir: z.enum(["asc", "desc"]).optional().default("desc").catch("desc"),
})

export const statsRangeSchema = z.object({
  range: z.enum(DATE_RANGE_KEYS).default("30d").catch("30d"),
})

export const supportCaseCreateSchema = z.object({
  contact_name: z.string().trim().min(1),
  contact_email: z.string().trim().toLowerCase().email(),
  contact_phone: z.string().trim().optional(),
  anonymous_device_id: z.string().trim().optional(),
  channel: z.enum(SUPPORT_CHANNELS),
  category: z.enum(SUPPORT_CATEGORIES).default("general"),
  subject: z.string().trim().min(1).max(200),
  message: z.string().trim().min(1).max(5000),
  related: z.object({ type: z.enum(SUPPORT_LINK_TYPES), id: z.number().int().positive() }).optional(),
})

export const supportMessageCreateSchema = z.object({
  body: z.string().trim().min(1).max(5000),
  internal_note: z.boolean().optional(),
})

export const supportCaseUpdateSchema = z.object({
  status: z.enum(SUPPORT_STATUSES).optional(),
  priority: z.enum(SUPPORT_PRIORITIES).optional(),
  category: z.enum(SUPPORT_CATEGORIES).optional(),
  assigned_to_clerk_id: z.string().nullable().optional(),
  assigned_to_email: z.string().nullable().optional(),
})

export const broadcastCreateSchema = z.object({
  title: z.string().trim().min(1).max(65),
  body: z.string().trim().min(1).max(178),
  category: z.enum(ANNOUNCEMENT_CATEGORIES),
  image_url: z.string().url().nullable().optional(),
  target_apps: z
    .array(z.enum(ANNOUNCEMENT_TARGET_APPS))
    .min(1, "Select at least one app.")
    .default(["customer-mobile"]),
})

export const documentExportRequestSchema = z.object({
  // "admin" covers the admin-only list pages (users, team, roles,
  // integrations) that have no section permission of their own.
  entity: z.enum([...OPS_PERMISSIONS, "admin"]),
  title: z.string().min(1).max(200),
  headers: z.array(z.string()).min(1).max(20),
  // Matches the current-page/selected-rows scope CSV export already
  // uses — this is not a full-dataset export.
  rows: z.array(z.array(z.string())).max(500),
  /** PDF when left out. The phone app asks for xlsx here; the web console builds its own. */
  format: z.enum(["pdf", "xlsx"]).optional(),
})

export type LeadCreateInput = z.infer<typeof leadCreateSchema>
export type LeadUpdateInput = z.infer<typeof leadUpdateSchema>
export type FleetCreateInput = z.infer<typeof fleetCreateSchema>
export type FleetUpdateInput = z.infer<typeof fleetUpdateSchema>
export type DriverCreateInput = z.infer<typeof driverCreateSchema>
export type DriverUpdateInput = z.infer<typeof driverUpdateSchema>
export type WaitlistCreateInput = z.infer<typeof waitlistCreateSchema>
export type WaitlistUpdateInput = z.infer<typeof waitlistUpdateSchema>
export type MediaKitCreateInput = z.infer<typeof mediaKitCreateSchema>
export type MediaKitUpdateInput = z.infer<typeof mediaKitUpdateSchema>
export type PlatformFlagUpdateInput = z.infer<typeof platformFlagUpdateSchema>
export type DriverProfileUpdateInput = z.infer<typeof driverProfileUpdateSchema>
export type DriverPayoutDetailsInput = z.infer<typeof driverPayoutDetailsSchema>
export type DriverProfileReviewInput = z.infer<typeof driverProfileReviewSchema>
export type CampaignCreateInput = z.infer<typeof campaignCreateSchema>
export type CampaignUpdateInput = z.infer<typeof campaignUpdateSchema>
export type CampaignReviewInput = z.infer<typeof campaignReviewSchema>
export type PaginationParams = z.infer<typeof paginationSchema>
export type LeadBulkInput = z.infer<typeof leadBulkSchema>
export type DriverBulkInput = z.infer<typeof driverBulkSchema>
export type FleetBulkInput = z.infer<typeof fleetBulkSchema>
export type WaitlistBulkInput = z.infer<typeof waitlistBulkSchema>
export type MediaKitBulkInput = z.infer<typeof mediaKitBulkSchema>
export type BroadcastCreateInput = z.infer<typeof broadcastCreateSchema>
export type SupportCaseCreateInput = z.infer<typeof supportCaseCreateSchema>
export type SupportMessageCreateInput = z.infer<typeof supportMessageCreateSchema>
export type SupportCaseUpdateInput = z.infer<typeof supportCaseUpdateSchema>
export type DocumentExportRequest = z.infer<typeof documentExportRequestSchema>

// ---------------------------------------------------------------------------
// Driver SOS / safety incidents
// ---------------------------------------------------------------------------

const latitude = z.number().min(-90).max(90)
const longitude = z.number().min(-180).max(180)
/** Metres. Capped rather than unbounded so a garbage reading can't be stored. */
const accuracyMetres = z.number().int().min(0).max(100_000)

/**
 * Every location field is optional: a driver with location denied, disabled,
 * or simply no fix must still be able to file the report. The API stores nulls
 * and ops sees "location unavailable".
 */
export const safetyIncidentCreateSchema = z.object({
  type: z.enum(SAFETY_INCIDENT_TYPES),
  channel: z.enum(["driver-web", "driver-mobile"]),
  description: z.string().trim().max(2000).optional(),
  reported_lat: latitude.optional(),
  reported_lng: longitude.optional(),
  reported_accuracy_m: accuracyMetres.optional(),
})

/** Drivers may only cancel. Every other transition is ops-only. */
export const safetyIncidentDriverUpdateSchema = z.object({
  status: z.literal("cancelled"),
})

export const safetyIncidentOpsUpdateSchema = z.object({
  status: z.enum(SAFETY_INCIDENT_STATUSES).optional(),
  severity: z.enum(SAFETY_SEVERITIES).optional(),
  resolution: z.string().trim().max(2000).optional(),
})

/** Both coordinates required — a half-fix is not a position. */
export const safetyIncidentLocationSchema = z.object({
  lat: latitude,
  lng: longitude,
  accuracy_m: accuracyMetres.optional(),
})

export const safetyIncidentMessageCreateSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  /** Ops-only; the driver routes hardcode false regardless of what is sent. */
  internal_note: z.boolean().optional(),
})

export type SafetyIncidentCreateInput = z.infer<typeof safetyIncidentCreateSchema>
export type SafetyIncidentDriverUpdateInput = z.infer<typeof safetyIncidentDriverUpdateSchema>
export type SafetyIncidentOpsUpdateInput = z.infer<typeof safetyIncidentOpsUpdateSchema>
export type SafetyIncidentLocationInput = z.infer<typeof safetyIncidentLocationSchema>
export type SafetyIncidentMessageCreateInput = z.infer<typeof safetyIncidentMessageCreateSchema>

/**
 * Ops records a ledger row by hand (Finance > Record transaction). For a top-up, spend or
 * refund the amount is a positive magnitude and the server applies the sign; an adjustment
 * is entered signed. Spend and refund rows say which category they belong to.
 */
export const recordTransactionSchema = z
  .object({
    orgId: z.number().int().positive(),
    kind: z.enum(WALLET_TRANSACTION_KINDS),
    amountKes: z
      .number()
      .finite()
      .refine((v) => v !== 0, "The amount can't be zero")
      .refine((v) => Math.abs(v) <= 100_000_000, "That amount is too large"),
    campaignId: z.number().int().positive().optional(),
    spendCategory: z.enum(SPEND_CATEGORIES).optional(),
    reference: z.string().trim().min(1).max(100).optional(),
    reason: z.string().trim().min(3, "Say why in a few words").max(500),
  })
  .superRefine((v, ctx) => {
    if (v.kind !== "adjustment" && v.amountKes < 0) {
      ctx.addIssue({ code: "custom", path: ["amountKes"], message: "Enter a positive amount; the type sets the sign" })
    }
    if ((v.kind === "spend" || v.kind === "refund") && !v.spendCategory) {
      ctx.addIssue({ code: "custom", path: ["spendCategory"], message: "Choose a category for spend and refunds" })
    }
  })

export type RecordTransactionInput = z.infer<typeof recordTransactionSchema>
