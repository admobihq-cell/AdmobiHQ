import type { Campaign, CampaignCreative, MediaAsset, Prisma } from "@prisma/client"

import { missingPanels, type CampaignFormat } from "@workspace/ops-contracts"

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
    missingCampaignCreatives(campaign.format, creatives.map((c) => c.media_asset)).length === 0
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
