import { z } from "zod"

/** What an advertiser can narrow their activity to. */
export const ADVERTISER_ACTIVITY_KINDS = [
  { value: "campaigns", label: "Campaigns" },
  { value: "reviews", label: "Admobi reviews" },
  { value: "files", label: "Artwork and files" },
  { value: "team", label: "Team and roles" },
] as const
export type AdvertiserActivityKind = (typeof ADVERTISER_ACTIVITY_KINDS)[number]["value"]

export const ADVERTISER_ACTIVITY_SORTS = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
] as const
export type AdvertiserActivitySort = (typeof ADVERTISER_ACTIVITY_SORTS)[number]["value"]

/** The period (`range`, or `from` and `to`) is read separately, as for the reports. */
export const advertiserActivityQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  kind: z.enum(["campaigns", "reviews", "files", "team"]).optional(),
  sort: z.enum(["newest", "oldest"]).default("newest"),
  cursor: z.string().trim().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
})
export type AdvertiserActivityQuery = z.infer<typeof advertiserActivityQuerySchema>

export type AdvertiserActivityItemDto = {
  id: number
  createdAt: string
  /** Human-readable label derived from action/entity — never the audit summary. */
  label: string
  /** Optional detail (e.g. campaign review_reason). */
  detail: string | null
  actorLabel: string
  entityType: string
  action: string
}

export type AdvertiserActivityPageDto = {
  items: AdvertiserActivityItemDto[]
  nextCursor: string | null
}
