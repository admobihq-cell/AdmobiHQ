import type { OpsMediaAsset } from "@prisma/client"
import { put } from "@vercel/blob"

import { nairobiDay, OPS_PICTURE_MAX_BYTES, type OpsPictureDto } from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"
import { dayDate } from "@/lib/reports/period"

import { readPicture } from "./read-picture"

/** The folder of every picture uploaded before the library, and by phone apps that don't have it yet. */
export const BEFORE_LIBRARY = "announcements"

export type StoredPicture = Pick<OpsMediaAsset, "url" | "content_type" | "size_bytes" | "width" | "height">

/** Checks the picture in an upload form and puts it in the public store. `error` says what to tell the person. */
export async function storePicture(form: FormData | null, folder: "ops-pictures" | typeof BEFORE_LIBRARY): Promise<StoredPicture | { error: string }> {
  const file = form?.get("file")
  if (!(file instanceof File)) return { error: "Missing file" }
  if (file.size > OPS_PICTURE_MAX_BYTES) return { error: "Image must be under 5MB" }
  const bytes = new Uint8Array(await file.arrayBuffer())
  const picture = readPicture(bytes)
  if (!picture) return { error: "Image must be JPEG, PNG, or WebP" }

  const blob = await put(`${folder}/${Date.now()}-${crypto.randomUUID()}.${picture.extension}`, new Blob([bytes]), {
    access: "public",
    contentType: picture.contentType,
  })
  return { url: blob.url, content_type: picture.contentType, size_bytes: file.size, width: picture.width, height: picture.height }
}

/** Uploaded through broadcast-image, which makes no library entry. Its folder in our own store is the proof. Names were always `<time>-<uuid>.<jpg, png or webp>`. */
function uploadedBeforeLibrary(address: string): boolean {
  // vercel_blob_rw_<store>_<secret>
  const store = process.env.BLOB_READ_WRITE_TOKEN?.split("_")[3]?.toLowerCase()
  if (!store || !URL.canParse(address)) return false
  const url = new URL(address)
  return url.origin === `https://${store}.public.blob.vercel-storage.com` && /^\/announcements\/[\w.-]+$/.test(url.pathname) && !url.username && !url.password
}

export const NOT_OUR_PICTURE = "Choose a picture from the library."

/**
 * The picture a message may carry, with its description. Only ones from the library or our own earlier uploads: null
 * for any other address. One that was removed is still fine, or a greeting and an old message couldn't keep theirs.
 */
export async function pictureForMessage(url: string | null | undefined): Promise<{ image_url: string | null; image_alt: string | null } | null> {
  if (!url) return { image_url: null, image_alt: null }
  const picture = await prisma.opsMediaAsset.findUnique({ where: { url }, select: { alt: true } })
  return picture || uploadedBeforeLibrary(url) ? { image_url: url, image_alt: picture?.alt ?? null } : null
}

export async function toPictureDtos(rows: OpsMediaAsset[]): Promise<OpsPictureDto[]> {
  const coming = await prisma.holidayGreeting.findMany({
    where: { image_url: { in: rows.map((row) => row.url) }, status: "planned", date: { gte: dayDate(nairobiDay(new Date())) } },
    select: { name: true, image_url: true },
    orderBy: { date: "asc" },
  })
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    alt: row.alt,
    url: row.url,
    width: row.width,
    height: row.height,
    size_bytes: row.size_bytes,
    created_by_email: row.created_by_email,
    created_at: row.created_at.toISOString(),
    used_by: [...new Set(coming.filter((holiday) => holiday.image_url === row.url).map((holiday) => holiday.name))],
  }))
}
