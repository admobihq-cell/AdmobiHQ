import { put } from "@vercel/blob"

import { OPS_PICTURE_MAX_BYTES } from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"

import { readPicture } from "./read-picture"

/** The folder of every picture uploaded before the library, and by phone apps that don't have it. */
const BEFORE_LIBRARY = "announcements"

/** Puts a picture in the public store, where emails and phones can load it. Null when it isn't a JPEG, PNG or WebP. */
export async function publishPicture(bytes: Uint8Array<ArrayBuffer>, folder: "ops-pictures" | typeof BEFORE_LIBRARY): Promise<string | null> {
  const picture = readPicture(bytes)
  if (!picture) return null
  const blob = await put(`${folder}/${Date.now()}-${crypto.randomUUID()}.${picture.extension}`, new Blob([bytes]), {
    access: "public",
    contentType: picture.contentType,
  })
  return blob.url
}

/** Checks and stores the picture in an older phone app's upload form. `error` says what to tell the person. */
export async function storePicture(form: FormData | null): Promise<{ url: string } | { error: string }> {
  const file = form?.get("file")
  if (!(file instanceof File)) return { error: "Missing file" }
  if (file.size > OPS_PICTURE_MAX_BYTES) return { error: "Image must be under 5MB" }
  const url = await publishPicture(new Uint8Array(await file.arrayBuffer()), BEFORE_LIBRARY)
  return url ? { url } : { error: "Image must be JPEG, PNG, or WebP" }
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
 * The picture a message may carry, with its description. Only public copies of our own files, or earlier uploads: null
 * for any other address. One that was removed is still fine, or a greeting and an old message couldn't keep theirs.
 */
export async function pictureForMessage(url: string | null | undefined): Promise<{ image_url: string | null; image_alt: string | null } | null> {
  if (!url) return { image_url: null, image_alt: null }
  const picture = await prisma.opsMediaAsset.findUnique({ where: { url }, select: { alt: true } })
  return picture || uploadedBeforeLibrary(url) ? { image_url: url, image_alt: picture?.alt ?? null } : null
}
