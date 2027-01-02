import { z } from "zod"

import { checkCreativeForFormat, videoTooLong } from "./creative-specs"
import type { CampaignFormat, OpsPermission } from "./enums"
import { moneyOutcomeUnknown } from "./payout-ui"
import { MEDIA_ASSET_NAME_MAX, campaignCreativeSlotSchema } from "./schemas"
import type { MediaAssetDto } from "./types"

/** The ops Media Manager: the team's own files, for messages and for bookings. Advertisers' files are `media_assets`. */

/** Any one of these opens the Media Manager. */
export const OPS_MEDIA_PERMISSIONS = ["campaigns", "announcements"] as const satisfies readonly OpsPermission[]

/** Of a picture uploaded by an older phone app. Everything else has MAX_CREATIVE_BYTES. */
export const OPS_PICTURE_MAX_BYTES = 5 * 1024 * 1024
export const OPS_PICTURE_ALT_MAX = 200

const alt = z.string().trim().min(1, "Describe the picture, for people who can't see it").max(OPS_PICTURE_ALT_MAX)

/** Rename, describe or move a file. `folderId` null takes it out of its folder. */
export const opsMediaUpdateSchema = z
  .strictObject({ name: z.string().trim().min(1, "Give the file a name").max(MEDIA_ASSET_NAME_MAX), alt, folderId: z.number().int().positive().nullable() })
  .partial()
  .refine((v) => Object.values(v).some((value) => value !== undefined), "Nothing to update")
export type OpsMediaUpdateInput = z.infer<typeof opsMediaUpdateSchema>

/** `alt` is needed only for a file that has no description yet. */
export const messagePictureSchema = z.strictObject({ alt: alt.optional() })

/** Artwork for a booking, copied from the ops Media Manager. */
export const bookingMediaSchema = z.strictObject({ opsMediaId: z.number().int().positive(), slot: campaignCreativeSlotSchema.default("all") })

/** Where a file is used. New kinds can be added: show `label` for one you don't know. */
export type OpsMediaUse = { kind: "greeting" | "announcement" | "booking"; label: string }

export type OpsMediaAssetDto = Omit<MediaAssetDto, "campaigns" | "status" | "source"> & {
  /** What it shows, in words. */
  alt: string | null
  /** The 1200 by 600 copy messages use, once there is one. */
  public_url: string | null
  /** A picture from before the Media Manager: there is no original to put on a screen. */
  message_only: boolean
  /** Coming greetings first. */
  used_in: OpsMediaUse[]
}

/** What a message carries. `name` is only for ops screens, and missing for one sent before the library. */
export type PickedPicture = { url: string; alt: string | null; name?: string }

/** Why a message can't use this file, or null when it can. */
export function messagePictureProblem(file: Pick<OpsMediaAssetDto, "resource_type" | "content_type">): string | null {
  if (file.resource_type === "video") return "Videos can't go in messages. Choose a PNG or JPG."
  if (file.content_type === "image/gif") return "GIFs can't go in messages. Choose a PNG or JPG."
  return null
}

/** Whether a booking can use this file. The API checks the same again. */
export function bookingArtworkCheck(
  campaign: { format: string; slot_seconds: number | null },
  file: Pick<OpsMediaAssetDto, "message_only" | "width" | "height" | "duration_seconds">,
): { level: "ok" | "warn" | "fail"; message: string | null } {
  if (file.message_only) return { level: "fail", message: MESSAGE_ONLY }
  const { width, height, duration_seconds } = file
  const shape = width == null || height == null ? null : checkCreativeForFormat(campaign.format as CampaignFormat, width, height)
  if (shape?.level === "fail") return { level: "fail", message: shape.message ?? null }
  const tooLong = videoTooLong(campaign, { width, height, durationSeconds: duration_seconds === null ? null : Number(duration_seconds) })
  if (tooLong) return { level: "fail", message: tooLong }
  return { level: shape?.level ?? "ok", message: shape?.message ?? null }
}
export const MESSAGE_ONLY = "This picture was made for messages. Upload the artwork itself to use it in a booking."

/** What to say before deleting a file for everyone. */
export function deleteMediaNote(file: Pick<OpsMediaAssetDto, "used_in">): string {
  const greetings = file.used_in.filter((use) => use.kind === "greeting").map((use) => use.label)
  const one = greetings.length === 1
  const names = one ? greetings[0] : `${greetings.slice(0, -1).join(", ")} and ${greetings.at(-1)}`
  return [
    "It will be gone for everyone on the team, and this can't be undone.",
    greetings.length > 0 ? `${names} ${one ? "uses" : "use"} it and will keep the picture. To change that, edit ${one ? "that greeting" : "those greetings"}.` : null,
    file.used_in.some((use) => use.kind === "announcement") ? "Messages already sent keep showing it." : null,
    file.used_in.some((use) => use.kind === "booking") ? "Bookings have their own copy and keep it." : null,
  ]
    .filter(Boolean)
    .join(" ")
}

/** One limit around a whole save: the sign-in, the upload and the answer. Its dialog can't be closed until it ends. */
export const PICTURE_SAVE_LIMIT_MS = 60_000

class PictureSaveTimeout extends Error {
  constructor() {
    super("We waited a minute and got no answer, so we don't know if the picture was saved. Check your connection and look in the library before you try again.")
  }
}

/** Fails a save that takes too long. An answer that comes after that is ignored. */
export function withinPictureLimit<T>(save: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new PictureSaveTimeout()), PICTURE_SAVE_LIMIT_MS)
  })
  return Promise.race([save, limit]).finally(() => clearTimeout(timer))
}

/** `message` is the app's own wording of the error. */
export const pictureSaveProblem = (error: unknown, message: string): string =>
  error instanceof PictureSaveTimeout
    ? error.message
    : moneyOutcomeUnknown((error as { status?: number } | null)?.status ?? null)
      ? "We lost the connection or the server had a problem, so we don't know if the picture was saved. Check your connection and look in the library before you try again."
      : `The picture wasn't saved. ${message}`
