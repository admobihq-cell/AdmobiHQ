import type { OpsMediaAsset, Prisma } from "@prisma/client"
import { del } from "@vercel/blob"

import { messagePictureProblem, nairobiDay, type OpsMediaAssetDto, type OpsMediaUse, type PickedPicture } from "@workspace/ops-contracts"

import { FROM_OPS_MEDIA, opsMediaIdOf, opsMediaSource } from "@/lib/campaigns/media-asset-store"
import { publishPicture } from "@/lib/ops-media/pictures"
import { prisma } from "@/lib/prisma"
import { dayDate } from "@/lib/reports/period"
import { destroyPrivateAsset, fetchPrivatePicture, type PrivateResourceType } from "@/lib/storage/private-media"

/** The banner every inbox, phone alert and email shows. */
const MESSAGE_SIZE = { width: 1200, height: 600 }

export const findOpsMedia = (id: number) => prisma.opsMediaAsset.findFirst({ where: { id, archived_at: null } })

const coming = () => ({ status: "planned", date: { gte: dayDate(nairobiDay(new Date())) } })
/** On a campaign ops booked. An advertiser may also put their copy on one of their own, which is no use of ours. */
const onBooking = { campaign: { booked_by_ops_id: { not: null } } }

/** Every file that is used somewhere, as a filter. Files hold no links: messages keep an address, bookings a copy. */
export async function usageFilter(usage: "used" | "unused"): Promise<Prisma.OpsMediaAssetWhereInput> {
  const [greetings, sent, copies] = await Promise.all([
    prisma.holidayGreeting.findMany({ where: { ...coming(), image_url: { not: null } }, select: { image_url: true }, distinct: ["image_url"] }),
    prisma.announcementBroadcast.findMany({ where: { deleted_at: null, image_url: { not: null } }, select: { image_url: true }, distinct: ["image_url"] }),
    prisma.mediaAsset.findMany({ where: { source: { startsWith: FROM_OPS_MEDIA }, attachments: { some: onBooking } }, select: { source: true }, distinct: ["source"] }),
  ])
  const urls = [...greetings, ...sent].flatMap((row) => row.image_url ?? [])
  const ids = copies.flatMap((copy) => opsMediaIdOf(copy.source) ?? [])
  return usage === "used"
    ? { OR: [{ url: { in: urls } }, { id: { in: ids } }] }
    : // `notIn` alone would drop the files that have no address at all.
      { id: { notIn: ids }, OR: [{ url: null }, { url: { notIn: urls } }] }
}

async function usesOf(rows: OpsMediaAsset[]): Promise<Map<number, OpsMediaUse[]>> {
  const urls = rows.flatMap((row) => row.url ?? [])
  const [greetings, sent, copies] = await Promise.all([
    prisma.holidayGreeting.findMany({ where: { ...coming(), image_url: { in: urls } }, select: { name: true, image_url: true }, orderBy: { date: "asc" } }),
    prisma.announcementBroadcast.findMany({ where: { deleted_at: null, image_url: { in: urls } }, select: { title: true, image_url: true }, orderBy: { id: "desc" }, distinct: ["image_url", "title"] }),
    prisma.mediaAsset.findMany({ where: { source: { in: rows.map((row) => opsMediaSource(row.id)) } }, select: { source: true, attachments: { where: onBooking, select: { campaign_id: true } } } }),
  ])
  return new Map(
    rows.map((row) => {
      const uses: OpsMediaUse[] = [
        ...greetings.filter((g) => g.image_url === row.url).map((g) => ({ kind: "greeting" as const, label: g.name })),
        ...sent.filter((b) => b.image_url === row.url).map((b) => ({ kind: "announcement" as const, label: b.title })),
        // No campaign name: people who only send announcements see this too.
        ...copies.filter((c) => c.source === opsMediaSource(row.id)).flatMap((c) => c.attachments.map((a) => ({ kind: "booking" as const, label: `Booking #${a.campaign_id}` }))),
      ]
      return [row.id, [...new Map(uses.map((use) => [`${use.kind} ${use.label}`, use])).values()]]
    }),
  )
}

/** `userId` is whoever asks: stars are their own. */
export async function toOpsMediaDtos(rows: OpsMediaAsset[], userId: string): Promise<OpsMediaAssetDto[]> {
  const [uses, stars] = await Promise.all([
    usesOf(rows),
    prisma.opsMediaStar.findMany({ where: { clerk_user_id: userId, ops_media_asset_id: { in: rows.map((row) => row.id) } }, select: { ops_media_asset_id: true } }),
  ])
  const starred = new Set(stars.map((star) => star.ops_media_asset_id))
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    alt: row.alt,
    public_url: row.url,
    message_only: row.cloudinary_public_id === null,
    resource_type: row.resource_type,
    content_type: row.content_type,
    size_bytes: row.size_bytes,
    width: row.width,
    height: row.height,
    duration_seconds: row.duration_seconds?.toString() ?? null,
    original_filename: row.original_filename,
    folder_id: row.folder_id,
    starred: starred.has(row.id),
    created_by_name: row.created_by_email,
    created_at: row.created_at.toISOString(),
    used_in: uses.get(row.id) ?? [],
  }))
}

type Refusal = { error: string; status: number }
const NOT_FOUND: Refusal = { error: "File not found", status: 404 }

const unpublish = (url: string) => del(url).catch((error: unknown) => console.error("[ops media] a public copy is left behind:", url, error))

/**
 * What a message needs to show this file: a public copy cut to the banner, and words for it. The copy is made once and
 * remembered, so choosing the file again, or two people choosing it at the same moment, ends with one.
 */
export async function messagePicture(id: number, words: string | undefined): Promise<{ picture: PickedPicture; made: boolean } | Refusal> {
  const file = await findOpsMedia(id)
  if (!file) return NOT_FOUND
  const problem = messagePictureProblem(file)
  if (problem) return { error: problem, status: 400 }
  const alt = file.alt ?? words
  if (!alt) return { error: "Describe the picture, for people who can't see it", status: 400 }

  let made = false
  if (!file.url) {
    if (!file.cloudinary_public_id) return NOT_FOUND
    const url = await publishPicture(await fetchPrivatePicture(file.cloudinary_public_id, MESSAGE_SIZE), "ops-pictures")
    if (!url) throw new Error("Storage didn't answer with a picture")
    // Nobody else's copy, and nothing deleted meanwhile.
    const saved = await prisma.opsMediaAsset.updateMany({ where: { id, url: null, archived_at: null }, data: { url } }).catch(async (error: unknown) => {
      // It can be saved with only the answer lost. Deleting the copy then would break every message that shows it.
      const saved = await prisma.opsMediaAsset.findUnique({ where: { url }, select: { id: true } }).catch(() => undefined)
      if (saved === null) await unpublish(url)
      else console.error("[ops media] kept a public copy after a failed save:", url)
      throw error
    })
    made = saved.count === 1
    if (!made) await unpublish(url)
  }
  if (!file.alt) await prisma.opsMediaAsset.updateMany({ where: { id, alt: null }, data: { alt } })

  const now = await findOpsMedia(id)
  return now?.url ? { picture: { url: now.url, alt: now.alt, name: now.name }, made } : NOT_FOUND
}

/**
 * Deletes a file for everyone. One with a public copy keeps its row, hidden: coming greetings and sent messages still
 * show that copy, and `pictureForMessage` reads the row. False when somebody else just did it.
 */
export async function deleteOpsMedia(file: OpsMediaAsset, email: string): Promise<boolean> {
  const { id } = file
  const gone = await prisma.$transaction(async (tx) => {
    const deleted = await tx.opsMediaAsset.deleteMany({ where: { id, url: null } })
    if (deleted.count === 1) return true
    const hidden = await tx.opsMediaAsset.updateMany({
      where: { id, archived_at: null },
      data: { archived_at: new Date(), archived_by_email: email, folder_id: null, cloudinary_public_id: null },
    })
    await tx.opsMediaStar.deleteMany({ where: { ops_media_asset_id: id } })
    return hidden.count === 1
  })
  // The row first: a leftover private file can't be reached, a row without its file is a broken item.
  if (gone && file.cloudinary_public_id) await destroyPrivateAsset(file.cloudinary_public_id, file.resource_type as PrivateResourceType)
  return gone
}
