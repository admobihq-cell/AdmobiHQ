import { z } from "zod"

import { directUploadSchema } from "./schemas"

/** New artwork for an approved campaign. The old ad stays until ops marks the new one loaded. */
export const CREATIVE_CHANGE_STATUSES = ["pending", "approved", "rejected", "cancelled", "loaded"] as const
export type CreativeChangeStatus = (typeof CREATIVE_CHANGE_STATUSES)[number]

/** One open change per campaign. Also the `artworkChange` filter on the ops campaigns list. */
export const OPEN_CREATIVE_CHANGE_STATUSES = ["pending", "approved"] as const
export type OpenCreativeChangeStatus = (typeof OPEN_CREATIVE_CHANGE_STATUSES)[number]

/** What the advertiser reads. */
export const CREATIVE_CHANGE_LABELS: Record<CreativeChangeStatus, string> = {
  pending: "Waiting for review",
  approved: "Approved, going on the screens",
  rejected: "Rejected",
  cancelled: "Cancelled",
  loaded: "On the screens",
}

/** What ops reads. */
export const OPS_CREATIVE_CHANGE_LABELS: Record<CreativeChangeStatus, string> = {
  pending: "New artwork to review",
  approved: "New artwork to load",
  rejected: "Rejected",
  cancelled: "Cancelled",
  loaded: "Loaded on the screens",
}

const creativeId = z.number().int().positive()

/** The artwork being replaced, and a library file or a finished direct upload to replace it with. */
export const creativeChangeCreateSchema = z.union([
  z.strictObject({ creativeId, mediaAssetId: z.number().int().positive() }),
  z.strictObject({ creativeId, ...directUploadSchema.shape }),
])
export type CreativeChangeCreateInput = z.infer<typeof creativeChangeCreateSchema>

export const creativeChangeReviewSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("approve") }),
  z.strictObject({ action: z.literal("reject"), reason: z.string().trim().min(3, "Say why, so they can fix it").max(2000) }),
  z.strictObject({ action: z.literal("loaded") }),
])
export type CreativeChangeReviewInput = z.infer<typeof creativeChangeReviewSchema>

export type CreativeChangeDto = {
  id: number
  campaign_id: number
  status: CreativeChangeStatus
  slot: string
  /** The attachment being replaced; null once it is gone. */
  old_creative_id: number | null
  old_name: string
  new_name: string
  /** The new file, while the change is open. Once loaded it is the campaign's own creative. */
  new_file: { media_asset_id: number; resource_type: string; content_type: string; duration_seconds: string | null } | null
  /** Shown to the advertiser as written. */
  review_reason: string | null
  reviewed_at: string | null
  loaded_at: string | null
  created_at: string
}
