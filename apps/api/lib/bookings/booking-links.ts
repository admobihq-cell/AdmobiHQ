import type { Prisma } from "@prisma/client"

import { nairobiDay, toDayIso } from "@workspace/ops-contracts"

import { CREATIVES_INCLUDE } from "@/lib/campaigns/campaign-store"
import { prisma } from "@/lib/prisma"
import { generateAccessToken, hashAccessToken } from "@/lib/support/support-token"

type Db = Prisma.TransactionClient | typeof prisma

/** The page stays up this long after the campaign ends. */
const KEEP_DAYS = 30

export function bookingUrl(token: string): string {
  const base = process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://app.admobihq.com"
  return `${base.replace(/\/$/, "")}/booking/${encodeURIComponent(token)}`
}

/** A new link to a booking's page. Only its hash is stored, so it can't be read back later: every
 * email and every "Copy link" makes one, and earlier ones keep working. */
export async function mintBookingLink(campaignId: number, db: Db = prisma): Promise<string> {
  const token = generateAccessToken()
  await db.bookingLink.create({ data: { campaign_id: campaignId, token_hash: hashAccessToken(token) } })
  return bookingUrl(token)
}

/** A link for a notice about this campaign, or null when it isn't an ops booking or was cancelled. */
export async function bookingLinkFor(campaignId: number): Promise<string | null> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { booked_by_ops_id: true, status: true } })
  return campaign?.booked_by_ops_id && campaign.status !== "cancelled" ? mintBookingLink(campaignId) : null
}

export function revokeBookingLinks(campaignId: number, db: Db = prisma) {
  return db.bookingLink.updateMany({ where: { campaign_id: campaignId, revoked_at: null }, data: { revoked_at: new Date() } })
}

export type Booking = Prisma.CampaignGetPayload<{ include: typeof BOOKING_INCLUDE }>
export const BOOKING_INCLUDE = {
  ...CREATIVES_INCLUDE,
  org: { select: { id: true, name: true, billing_email: true, deleted_at: true, _count: { select: { members: { where: { removed_at: null } } } } } },
} as const

/** The booking a link opens, or null: unknown, revoked, or long over. Callers answer 404 for all three. */
export async function loadBookingByToken(token: string): Promise<(Booking & { org_id: number }) | null> {
  if (!token?.trim()) return null
  const link = await prisma.bookingLink.findUnique({
    where: { token_hash: hashAccessToken(token) },
    include: { campaign: { include: BOOKING_INCLUDE } },
  })
  const c = link?.campaign
  if (!link || link.revoked_at || !c?.booked_by_ops_id || c.org_id == null || !c.org || c.org.deleted_at) {
    // A run of these is someone guessing links.
    console.warn("[authz] booking link not found")
    return null
  }
  const oldest = nairobiDay(new Date(Date.now() - KEEP_DAYS * 86_400_000))
  if (c.ends_on && toDayIso(c.ends_on) < oldest) return null
  return { ...c, org_id: c.org_id }
}

export async function loadOpsBooking(id: number): Promise<(Booking & { org_id: number }) | null> {
  const c = await prisma.campaign.findUnique({ where: { id }, include: BOOKING_INCLUDE })
  return c?.booked_by_ops_id && c.org_id != null ? { ...c, org_id: c.org_id } : null
}
