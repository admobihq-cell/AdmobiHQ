import { z } from "zod"

/** The automatic reports an organization chooses recipients for. */
export const REPORT_KINDS = ["monthly", "campaign"] as const
export type ReportKind = (typeof REPORT_KINDS)[number]

const recipients = z
  .array(z.string().trim().min(1).max(64))
  .max(50, "Choose at most 50 people")
  .refine((ids) => new Set(ids).size === ids.length, "Each person can be listed once")

/** Clerk user ids of active members. An empty list means nobody gets that report. */
export const reportSettingsSchema = z.strictObject({
  monthly: recipients,
  campaign: recipients,
  /** `savedAt` of the lists they started from. When someone has saved since, this save is refused. Left out: not checked. */
  savedAt: z.iso.datetime().nullish(),
})
export type ReportSettingsInput = z.infer<typeof reportSettingsSchema>

export type ReportSettingsDto = ReportSettingsInput & {
  /** False until someone saves: the owner and admins get both reports until then, and are the ones listed. */
  configured: boolean
  /** When the lists were last saved. Null until someone does. */
  savedAt: string | null
  members: { clerkUserId: string; name: string | null; email: string | null; /** Without it their copy has no money in it. */ canSeeMoney: boolean }[]
}

export const SHARE_LINK_DAYS = 30

export type ReportShareLinkDto = {
  id: number
  createdByName: string | null
  createdAt: string
  expiresAt: string
  revokedAt: string | null
}
/** The address is shown once: only its hash is stored. */
export type ReportShareLinkCreatedDto = ReportShareLinkDto & { url: string }

/** What anyone holding a share link sees. Never money. */
export type PublicCampaignReportDto = {
  campaignName: string
  orgName: string
  market: string | null
  format: string
  startsOn: string | null
  endsOn: string | null
  playsBooked: number | null
  /** Null until delivery is measured, never 0. */
  playsDelivered: number | null
  deliveryRate: number | null
  artwork: { name: string; resourceType: string }[]
  /** When these numbers were read. */
  asOf: string
  expiresAt: string
}
