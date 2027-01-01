import type { Campaign, CampaignCreative, MediaAsset, Prisma } from "@prisma/client"

import { DEFAULT_SLOT_SECONDS, missingPanels, OPEN_CREATIVE_CHANGE_STATUSES, panelForCreative, type CampaignFormat } from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"

/** Statuses in which an advertiser may still change a campaign. Mirrors
 * EDITABLE_STATUSES in lib/driver/driver-profile-store.ts. A campaign under review
 * ("submitted") is frozen so its content can't shift under the reviewer, and
 * an "approved" one is frozen so a flight can't be rewritten after sign-off —
 * both cases need ops to walk the status back first. */
export const EDITABLE_STATUSES = new Set(["draft", "changes_requested", "rejected"])

/** Drafts aren't ops's concern yet — an advertiser still filling out the
 * wizard shouldn't appear in the review queue. Everything past that is listed,
 * newest first, with a status filter to narrow further. */
export const DEFAULT_LIST_STATUSES = ["submitted", "approved", "rejected", "changes_requested", "cancelled"]

/** An attachment together with the library file it points at — everything a
 * creative's DTO, file proxy and submit check need. */
export type CampaignCreativeWithAsset = CampaignCreative & { media_asset: MediaAsset }

export type CampaignWithCreatives = Campaign & { creatives: CampaignCreativeWithAsset[] }

/** Every campaign read that ends in toCampaignDto uses this include. */
export const CREATIVES_INCLUDE = {
  creatives: { orderBy: { created_at: "asc" }, include: { media_asset: true } },
} as const

/** For one campaign's own page: also its artwork changes and the campaigns linked to it. */
export const CAMPAIGN_DETAIL_INCLUDE = {
  ...CREATIVES_INCLUDE,
  creativeChanges: { orderBy: { id: "desc" }, take: 20, include: { media_asset: true } },
  continuesCampaign: { select: { id: true, name: true, status: true } },
  continuedBy: {
    where: { status: { notIn: ["cancelled", "rejected"] as string[] } },
    orderBy: { id: "asc" },
    select: { id: true, name: true, status: true, starts_on: true, ends_on: true },
  },
} satisfies Prisma.CampaignInclude

export type CampaignDetail = Prisma.CampaignGetPayload<{ include: typeof CAMPAIGN_DETAIL_INCLUDE }>

/** An artwork change still waiting for review, or approved and not yet on the screens. */
export const OPEN_CHANGE = { status: { in: [...OPEN_CREATIVE_CHANGE_STATUSES] as string[] } }

export const CAMPAIGN_STOPPED = "The campaign was stopped before this artwork went on the screens."

/**
 * Cancels open artwork changes, and lets go of their files so they can be deleted. Call it in the transaction that
 * takes a campaign out of `approved`: a change left open could later be loaded onto a campaign nobody approved.
 */
export async function closeOpenChanges(tx: Prisma.TransactionClient, where: Prisma.CampaignCreativeChangeWhereInput, reason: string): Promise<number> {
  const { count } = await tx.campaignCreativeChange.updateMany({
    where: { AND: [where, OPEN_CHANGE] },
    data: { status: "cancelled", media_asset_id: null, review_reason: reason },
  })
  return count
}

/**
 * Returns the campaign only if this org owns it, and null otherwise — for
 * both "no such campaign" and "someone else's org's campaign".
 *
 * Callers turn null into a 404, never a 403: a 403 would confirm that a given
 * id exists, letting anyone enumerate the campaign table. Same rule the driver
 * document routes follow.
 */
export async function getOwnedCampaign(
  orgId: number,
  id: number,
): Promise<CampaignWithCreatives | null> {
  const campaign = await prisma.campaign.findUnique({
    where: { id },
    include: CREATIVES_INCLUDE,
  })
  if (!campaign || campaign.org_id !== orgId) return null
  return campaign
}

/**
 * Runs `write` with the campaign row locked, or returns null when the campaign stopped being editable
 * since it was read: a slow upload can outlast a submit from another tab, and artwork must not change
 * under a reviewer.
 */
export function whileEditable<T>(campaignId: number, write: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T | null> {
  return prisma.$transaction(
    async (tx) => {
      const [row] = await tx.$queryRaw<{ status: string }[]>`SELECT status FROM campaigns WHERE id = ${campaignId} FOR UPDATE`
      return row && EDITABLE_STATUSES.has(row.status) ? write(tx) : null
    },
    { maxWait: 10_000, timeout: 20_000 },
  )
}

/**
 * Whether the campaign still has everything a submission needs, read inside the caller's transaction
 * with the campaign locked. The routes check first for a useful message; a teammate can take a
 * creative off, or the payer can edit in another tab, before the money or the submit lands.
 */
export async function isReadyToSubmit(tx: Prisma.TransactionClient, campaign: Campaign): Promise<boolean> {
  const creatives = await tx.campaignCreative.findMany({ where: { campaign_id: campaign.id }, include: { media_asset: true } })
  return (
    missingCampaignFields(campaign).length === 0 &&
    artworkNeeded({ ...campaign, creatives }).length === 0
  )
}

export const CAMPAIGN_LOCKED = "This campaign was submitted while you were changing its artwork. Refresh to see where it stands."

export function listOwnedCampaigns(orgId: number): Promise<CampaignWithCreatives[]> {
  return prisma.campaign.findMany({
    where: { org_id: orgId },
    orderBy: { created_at: "desc" },
    include: CREATIVES_INCLUDE,
  })
}

/**
 * Fields required before a campaign can move from an editable status to
 * "submitted". Returns the missing field names (empty = ready), matching
 * missingProfileFields' contract so the route can return the same
 * { missingFields, ... } 400 shape the driver submit route does.
 *
 * Deliberately NOT required: objective, corridors, notes, and the contact
 * fields. Those help the account manager but shouldn't block a submission —
 * ops can ask for them in review.
 */
export function missingCampaignFields(campaign: Campaign): string[] {
  const missing: string[] = []
  if (!campaign.name?.trim()) missing.push("name")
  if (!campaign.market) missing.push("market")
  if (!campaign.format) missing.push("format")
  if (campaign.budget_kes == null) missing.push("budget_kes")
  if (!campaign.starts_on) missing.push("starts_on")
  if (!campaign.ends_on) missing.push("ends_on")
  return missing
}

/**
 * Which panels still have no artwork.
 *
 * A "both" campaign runs on two physically different panels (3:1 taxi top and
 * 1:1 bike box), so one creative cannot satisfy it — each spec needs at least
 * one creative whose dimensions fit. Creatives are only attached after passing
 * the dimension check, so matching on aspect ratio here is enough.
 *
 * Returns the labels of unsatisfied panels (empty = ready).
 */
export function missingCampaignCreatives(
  format: string,
  creatives: Array<{ width: number | null; height: number | null }>,
): string[] {
  // Same checker the upload route gates on, so "accepted at upload" and
  // "counts toward submit" can never drift apart.
  return missingPanels(format as CampaignFormat, creatives).map((spec) => spec.label)
}

/** A "15 second" export is often a few frames over. */
const LENGTH_SLACK_SECONDS = 0.5

/**
 * Why a video can't run on this campaign: it is longer than the seconds each play pays for. Null when it fits.
 * Bikes are paid for by the day, so artwork for them may be any length.
 */
export function videoTooLong(
  campaign: Pick<Campaign, "format" | "slot_seconds">,
  file: { width: number | null; height: number | null; durationSeconds: number | null },
  advice = "Use a shorter video or a longer ad length.",
): string | null {
  const over = overLength(campaign, file)
  return over && `This video is ${over.seconds} seconds long, and this campaign's ad length is ${over.paid}. ${advice}`
}

/** For someone on a booking link, who can't change the ad length. */
export const LINK_VIDEO_ADVICE = "Use a shorter video, or contact us."

function overLength(campaign: Pick<Campaign, "format" | "slot_seconds">, file: { width: number | null; height: number | null; durationSeconds: number | null }) {
  if (campaign.format === "delivery_bike" || panelForCreative(file) === "delivery_bike") return null
  const paid = campaign.slot_seconds ?? DEFAULT_SLOT_SECONDS
  if (file.durationSeconds == null || file.durationSeconds <= paid + LENGTH_SLACK_SECONDS) return null
  return { seconds: Number(file.durationSeconds.toFixed(1)), paid }
}

type WithArtwork = Pick<Campaign, "format" | "slot_seconds"> & { creatives: CampaignCreativeWithAsset[] }

/** What the artwork still lacks before review, as a list to show: panels with none, and videos that are too long. */
export function artworkNeeded(campaign: WithArtwork): string[] {
  return [
    ...missingCampaignCreatives(campaign.format, campaign.creatives.map((c) => c.media_asset)),
    ...campaign.creatives.flatMap(({ media_asset: file }) => {
      const over = overLength(campaign, assetShape(file))
      return over ? `a shorter video to replace "${file.original_filename ?? file.name}" (${over.seconds} seconds, the ad is ${over.paid})` : []
    }),
  ]
}

/** The same check for artwork already attached: the ad length can be shortened after a video was added. */
export function attachedVideoTooLong(campaign: WithArtwork, advice?: string): string | null {
  for (const { media_asset } of campaign.creatives) {
    const problem = videoTooLong(campaign, assetShape(media_asset), advice)
    if (problem) return `"${media_asset.name}": ${problem}`
  }
  return null
}

export const assetShape = (asset: Pick<MediaAsset, "width" | "height" | "duration_seconds">) => ({
  width: asset.width,
  height: asset.height,
  durationSeconds: asset.duration_seconds == null ? null : Number(asset.duration_seconds),
})
