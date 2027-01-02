import { z } from "zod"

/** The ops team's own pictures, for announcements and holiday greetings. Advertisers' files are `media_assets`. */

export const OPS_PICTURE_MAX_BYTES = 5 * 1024 * 1024
export const OPS_PICTURE_NAME_MAX = 80
export const OPS_PICTURE_ALT_MAX = 200

const name = z.string().trim().min(1, "Give the picture a name").max(OPS_PICTURE_NAME_MAX)
const alt = z.string().trim().min(1, "Describe the picture, for people who can't see it").max(OPS_PICTURE_ALT_MAX)

/** Sent next to `file` in the upload form. */
export const opsPictureCreateSchema = z.strictObject({ name, alt })
export const opsPictureUpdateSchema = z
  .strictObject({ name, alt })
  .partial()
  .refine((v) => Object.values(v).some((value) => value !== undefined), "Nothing to update")
export type OpsPictureCreateInput = z.infer<typeof opsPictureCreateSchema>
export type OpsPictureUpdateInput = z.infer<typeof opsPictureUpdateSchema>

export type OpsPictureDto = {
  id: number
  name: string
  /** What it shows, in words. */
  alt: string
  url: string
  width: number
  height: number
  size_bytes: number
  created_by_email: string
  created_at: string
  /** Names of the coming holiday greetings that use it. */
  used_by: string[]
}

/** What a message carries. `name` is only for ops screens, and missing for one sent before the library. */
export type PickedPicture = { url: string; alt: string | null; name?: string }

/** What to say before removing one: it only leaves the library. */
export function removePictureNote(picture: Pick<OpsPictureDto, "used_by">): string {
  const kept = "Messages already sent keep showing it."
  if (picture.used_by.length === 0) return `Nobody can choose it any more. ${kept}`
  const names = picture.used_by.length === 1 ? picture.used_by[0]! : `${picture.used_by.slice(0, -1).join(", ")} and ${picture.used_by.at(-1)!}`
  const one = picture.used_by.length === 1
  return `${names} ${one ? "uses" : "use"} it and will keep it. To change that, edit ${one ? "that greeting" : "those greetings"}. ${kept}`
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
  error instanceof PictureSaveTimeout ? error.message : `The picture wasn't saved. ${message}`

/** A file name as a starting point for the picture's name: "jamhuri_day-2.png" becomes "jamhuri day 2". */
export const pictureNameFromFile = (fileName: string): string =>
  fileName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, OPS_PICTURE_NAME_MAX)
