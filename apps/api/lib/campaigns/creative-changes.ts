import { Prisma, type Campaign, type CampaignCreative, type MediaAsset } from "@prisma/client"
import type { NextResponse } from "next/server"

import {
  CREATIVE_CHANGE_LABELS,
  nairobiDay,
  panelForCreative,
  toDayIso,
  type CampaignFormat,
  type CreativeChangeCreateInput,
  type CreativeChangeDto,
  type CreativeChangeReviewInput,
  type CreativeChangeStatus,
} from "@workspace/ops-contracts"

import { AccountRestrictedError, assertOrgMayAct, restrictedResponse } from "@/lib/access/restrictions"
import { fanOutCustomerCampaignNotice, listOrgMemberIdsWithPermission } from "@/lib/advertiser/advertiser-notify"
import { jsonError } from "@/lib/api-utils"
import { auditFromCustomerUser, auditFromOpsUser } from "@/lib/audit"
import { checkAgainstFormat, discardUpload, formatMismatch } from "@/lib/campaigns/attach-creative"
import { toCreativeChangeDto } from "@/lib/campaigns/campaign-dto"
import {
  assetShape,
  CAMPAIGN_STOPPED,
  closeOpenChanges,
  EDITABLE_STATUSES,
  missingCampaignCreatives,
  OPEN_CHANGE,
  videoTooLong,
  type CampaignCreativeWithAsset,
  type CampaignWithCreatives,
} from "@/lib/campaigns/campaign-store"
import {
  claimDirectUpload,
  getOwnedMediaAsset,
  mediaAssetCreateData,
  type StoredCreativeFile,
} from "@/lib/campaigns/media-asset-store"
import type { OpsAccess, ReviewOutcome } from "@/lib/campaigns/review-campaign"
import type { Notice } from "@/lib/notifications/send-once"
import { flightEnded, lockOrg } from "@/lib/payments/funding"
import { prisma } from "@/lib/prisma"
import { notifyOpsStaffAlert } from "@/lib/push/ops-alerts"
import { liveChannel, publishLive } from "@/lib/realtime"
import { lockCampaign } from "@/lib/slots/slot-store"

/**
 * New artwork for a campaign that is already approved. The campaign's own artwork stays as it is, and keeps
 * playing, until ops says the new file is loaded on the screens: only then do the two swap. Locks are taken in the
 * order funding takes them: organization, campaign, change.
 */

type Tx = Prisma.TransactionClient
type Actor = { orgId: number; userId: string }
const TX = { maxWait: 10_000, timeout: 20_000 }

const FLIGHT_OVER = "The campaign ended before this artwork went on the screens."
const ALREADY_OPEN = "New artwork is already on its way for this campaign. Cancel that change first, or wait for it to finish."
const JUST_CLOSED = "This change was just closed. Refresh to see it."
const ALREADY_ON = "That file is already on this campaign"

/** Thrown inside a transaction to undo it. */
class Refused extends Error {}

function notReplaceable(campaign: Pick<Campaign, "status" | "ends_on">): string | null {
  if (EDITABLE_STATUSES.has(campaign.status)) return "This campaign can still be edited, so change its artwork directly."
  if (campaign.status !== "approved") return "Artwork can only be replaced on an approved campaign."
  return flightEnded(campaign) ? "This campaign has ended, so its artwork can't be replaced." : null
}

type NewFile = { id?: number; width: number | null; height: number | null }

/** Why this file can't take the old one's place among the campaign's artwork as it is now. */
function cannotSwap(format: string, creatives: CampaignCreativeWithAsset[], old: CampaignCreative, file: NewFile): string | null {
  if (creatives.some((c) => c.media_asset_id === file.id && c.slot === old.slot)) return ALREADY_ON
  const now = missingCampaignCreatives(format, creatives.map((c) => c.media_asset))
  const after = missingCampaignCreatives(format, creatives.map((c) => (c.id === old.id ? file : c.media_asset)))
  const lost = after.filter((panel) => !now.includes(panel))
  return lost.length > 0 ? `This file would leave the ${lost.join(" and ")} without artwork that fits` : null
}

const artworkOf = (tx: Tx, campaignId: number) =>
  tx.campaignCreative.findMany({ where: { campaign_id: campaignId }, include: { media_asset: true } })

export async function requestCreativeChange(
  actor: Actor,
  campaign: CampaignWithCreatives,
  input: CreativeChangeCreateInput,
): Promise<{ change: CreativeChangeDto; error?: undefined } | { change?: undefined; error: NextResponse }> {
  // The cheap refusals first, so a file isn't fetched for nothing. All of it is checked again under the lock.
  const closed = notReplaceable(campaign)
  if (closed) return { error: jsonError(closed, 409) }
  const old = campaign.creatives.find((c) => c.id === input.creativeId)
  if (!old) return { error: jsonError("That artwork isn't on this campaign", 404) }

  let stored: StoredCreativeFile | undefined
  let asset: MediaAsset | undefined
  if ("mediaAssetId" in input) {
    asset = (await getOwnedMediaAsset(actor.orgId, input.mediaAssetId)) ?? undefined
    if (!asset) return { error: jsonError("That file isn't in your Media Manager", 404) }
  } else {
    const claimed = await claimDirectUpload(actor.orgId, input)
    if (claimed.error) return { error: claimed.error }
    stored = claimed.stored
  }
  const refuse = async (error: NextResponse) => {
    if (stored) await discardUpload(stored)
    return { error }
  }

  const shape = asset ? assetShape(asset) : stored!.uploaded
  // The panel the old file is made for, not the campaign's format: bike artwork fits a campaign on both, but it
  // can't take the place of a taxi's.
  const panel: CampaignFormat = panelForCreative(old.media_asset) ?? (campaign.format as CampaignFormat)
  const check = checkAgainstFormat(panel, shape.width, shape.height)
  if (!check.ok) return refuse(formatMismatch(panel, check.message))
  const tooLong = videoTooLong(campaign, shape, "Use a shorter video.")
  if (tooLong) return refuse(jsonError(tooLong, 400))

  let change
  try {
    change = await prisma.$transaction(async (tx) => {
      await lockOrg(tx, actor.orgId)
      const org = await tx.advertiserOrg.findUnique({ where: { id: actor.orgId }, select: { deleted_at: true } })
      if (!org || org.deleted_at) throw new Refused("This organization was deleted")
      await assertOrgMayAct(actor.orgId, tx)
      const current = await lockCampaign(tx, campaign.id)
      const blocked = notReplaceable(current)
      if (blocked) throw new Refused(blocked)
      if (await tx.campaignCreativeChange.findFirst({ where: { campaign_id: campaign.id, ...OPEN_CHANGE }, select: { id: true } })) {
        throw new Refused(ALREADY_OPEN)
      }
      const creatives = await artworkOf(tx, campaign.id)
      const replaced = creatives.find((c) => c.id === old.id)
      if (!replaced) throw new Refused("That artwork was just replaced. Refresh and try again.")
      const problem = cannotSwap(current.format, creatives, replaced, { id: asset?.id, width: shape.width, height: shape.height })
      if (problem) throw new Refused(problem)

      const file =
        asset ??
        (await tx.mediaAsset.create({
          data: mediaAssetCreateData({ orgId: actor.orgId, userId: actor.userId, filename: "filename" in input ? input.filename : null, stored: stored! }),
        }))
      return tx.campaignCreativeChange.create({
        data: {
          campaign_id: campaign.id,
          old_creative_id: replaced.id,
          old_name: replaced.media_asset.name,
          media_asset_id: file.id,
          new_name: file.name,
          slot: replaced.slot,
          requested_by: actor.userId,
        },
        include: { media_asset: true },
      })
    }, TX)
  } catch (error) {
    if (error instanceof Refused) return refuse(jsonError(error.message, 409))
    if (error instanceof AccountRestrictedError) return refuse(restrictedResponse(error))
    // P2002: the same upload was saved a moment ago. P2003: the library file was deleted meanwhile.
    if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2003")) {
      return { error: jsonError(error.code === "P2002" ? "That upload is already saved. Refresh to see it." : "That file was just deleted. Pick another one.", 409) }
    }
    throw error
  }

  await publishLive([liveChannel.ops], { topic: "campaign", id: campaign.id, type: "artwork", actor: actor.userId })
  await auditFromCustomerUser(actor.userId, {
    action: "create",
    entity_type: "campaign",
    entity_id: campaign.id,
    summary: `Campaign #${campaign.id} "${campaign.name}": new artwork "${change.new_name}" sent to replace "${change.old_name}"`,
  })
  // The type a phone already knows, so the alert opens the campaign on older ops apps too.
  await notifyOpsStaffAlert({
    type: "campaign_submission",
    entityId: campaign.id,
    submitterName: campaign.name,
    title: "New artwork to review",
    body: `${campaign.name} is already approved. Its current artwork stays on until you approve and load the new one.`,
  })
  return { change: toCreativeChangeDto(change) }
}

/** The advertiser takes it back. Allowed until it is on the screens. Null when there is no such change. */
export async function cancelCreativeChange(
  actor: Actor,
  campaign: Pick<Campaign, "id" | "name">,
  changeId: number,
): Promise<{ change: CreativeChangeDto; error?: undefined } | { change?: undefined; error: NextResponse }> {
  const where = { id: changeId, campaign_id: campaign.id }
  const { count, change, wasApproved } = await prisma.$transaction(async (tx) => {
    await lockCampaign(tx, campaign.id)
    const before = await tx.campaignCreativeChange.findFirst({ where, select: { status: true } })
    const { count } = await tx.campaignCreativeChange.updateMany({ where: { ...where, ...OPEN_CHANGE }, data: { status: "cancelled", media_asset_id: null } })
    return { count, wasApproved: before?.status === "approved", change: await tx.campaignCreativeChange.findFirst({ where, include: { media_asset: true } }) }
  }, TX)
  if (!change) return { error: jsonError("Not found", 404) }
  if (count === 0) {
    return {
      error: jsonError(
        change.status === "loaded" ? "The new artwork is already on the screens, so it can't be cancelled. Send another change instead." : "This change is already closed",
        409,
      ),
    }
  }
  await publishLive([liveChannel.ops], { topic: "campaign", id: campaign.id, type: "artwork", actor: actor.userId })
  await auditFromCustomerUser(actor.userId, {
    action: "update",
    entity_type: "campaign",
    entity_id: campaign.id,
    summary: `Campaign #${campaign.id} "${campaign.name}": new artwork "${change.new_name}" withdrawn by the advertiser`,
  })
  if (wasApproved) {
    // Someone may be loading it right now.
    await notifyOpsStaffAlert({
      type: "campaign_submission",
      entityId: campaign.id,
      submitterName: campaign.name,
      title: "Approved artwork withdrawn",
      body: `${campaign.name}: the advertiser withdrew "${change.new_name}". Don't load it. Keep the old artwork on the screens.`,
    })
  }
  return { change: toCreativeChangeDto(change) }
}

type Decision = CreativeChangeReviewInput["action"]
/** The step each decision needs to find the change at. Anything else means someone got there first. */
const FROM: Record<Decision, CreativeChangeStatus> = { approve: "pending", reject: "pending", loaded: "approved" }

const NOTICE: Record<Decision, { type: string; title: string; body: (campaign: string, reason: string | null) => string }> = {
  approve: {
    type: "campaign_artwork_approved",
    title: "New artwork approved",
    body: (name) => `The new artwork for "${name}" is approved. Your current ad keeps playing until we load it on the screens.`,
  },
  reject: {
    type: "campaign_artwork_rejected",
    title: "New artwork not approved",
    body: (name, reason) => `Your current ad for "${name}" keeps playing. ${reason ?? ""}`.trim(),
  },
  loaded: {
    type: "campaign_artwork_loaded",
    title: "New artwork is on the screens",
    body: (name) => `"${name}" now plays your new artwork.`,
  },
}

function movedOn(action: Decision, change: { status: string; review_reason: string | null }): string {
  if (change.status === "cancelled") {
    return change.review_reason
      ? `This change was cancelled: ${change.review_reason} Keep the old artwork on.`
      : "The advertiser withdrew this artwork. Keep the old artwork on the screens."
  }
  if (action === "loaded" && change.status === "pending") return "Approve this artwork before it goes on the screens"
  return `This change moved on while you had it open. It is now: ${CREATIVE_CHANGE_LABELS[change.status as CreativeChangeStatus]}. Refresh to see it.`
}

/** One ops decision on new artwork: approve it, reject it, or say that it is on the screens, which makes the swap. */
export async function reviewCreativeChange(
  access: OpsAccess,
  campaignId: number,
  changeId: number,
  input: CreativeChangeReviewInput,
): Promise<ReviewOutcome<null>> {
  const { action } = input
  const reason = input.action === "reject" ? input.reason : null
  const stale = (error: string) => ({ ok: false, status: 409, error }) as const
  const exists = await prisma.campaignCreativeChange.findFirst({ where: { id: changeId, campaign_id: campaignId }, select: { campaign: { select: { org_id: true } } } })
  if (!exists) return { ok: false, status: 404, error: "Not found" }

  const outcome = await prisma.$transaction(async (tx) => {
    // The organization first, as everywhere: a suspension being placed is then seen by the check below.
    if (exists.campaign.org_id !== null) await lockOrg(tx, exists.campaign.org_id)
    const campaign = await lockCampaign(tx, campaignId)
    const change = await tx.campaignCreativeChange.findUniqueOrThrow({ where: { id: changeId }, include: { media_asset: true } })
    // Returned, not thrown: closing the change must be saved along with the refusal.
    const close = async (why: string) => {
      const closed = (await closeOpenChanges(tx, { id: changeId }, why)) > 0
      return { ...stale(`${why} The change is now closed.`), closed }
    }
    if (change.status !== FROM[action]) return stale(movedOn(action, change))
    if (campaign.status !== "approved") return close(CAMPAIGN_STOPPED)
    if (flightEnded(campaign)) return close(FLIGHT_OVER)

    const at = new Date()
    // Can still find nothing: deleting the organization closes changes without the campaign's lock.
    const take = (data: Prisma.CampaignCreativeChangeUncheckedUpdateManyInput) =>
      tx.campaignCreativeChange.updateMany({ where: { id: changeId, status: FROM[action] }, data })
    const reviewed = { reviewed_by_email: access.email, reviewed_at: at }

    if (action === "reject") {
      const { count } = await take({ ...reviewed, status: "rejected", review_reason: reason, media_asset_id: null })
      if (count === 0) return stale(JUST_CLOSED)
      return { ok: true, campaign, change } as const
    }

    const creatives = await artworkOf(tx, campaignId)
    const old = creatives.find((c) => c.id === change.old_creative_id)
    const file = change.media_asset
    if (!old || !file) return close("The artwork it replaces is no longer on the campaign.")
    const problem = cannotSwap(campaign.format, creatives, old, file)
    if (problem) return close(`${problem}.`)

    if (action === "approve") {
      try {
        await assertOrgMayAct(campaign.org_id, tx)
      } catch (error) {
        if (error instanceof AccountRestrictedError) return stale("This organization is suspended. Reject the artwork, or lift the suspension first.")
        throw error
      }
      const { count } = await take({ ...reviewed, status: "approved" })
      if (count === 0) return stale(JUST_CLOSED)
      return { ok: true, campaign, change } as const
    }

    // Loaded: the change is taken before the artwork is touched.
    const { count } = await take({ status: "loaded", media_asset_id: null, loaded_by_email: access.email, loaded_at: at })
    if (count === 0) return stale(JUST_CLOSED)
    // A new row, never the old one edited: a creative's file is cached by its id.
    await tx.campaignCreative.create({ data: { campaign_id: campaignId, media_asset_id: file.id, slot: change.slot } })
    await tx.campaignCreative.delete({ where: { id: old.id } })
    return { ok: true, campaign, change } as const
  }, TX)
  // Even a refusal may have closed the change.
  await publishLive([liveChannel.ops], { topic: "campaign", id: campaignId, type: "artwork", actor: access.userId })
  if (!outcome.ok) {
    if ("closed" in outcome && outcome.closed) await tellClosed({ id: changeId })
    return { ok: false, status: outcome.status, error: outcome.error }
  }

  const { campaign, change } = outcome
  const did = { approve: "approved", reject: "rejected", loaded: "loaded on the screens" }[action]
  await auditFromOpsUser(access, {
    action: "update",
    entity_type: "campaign",
    entity_id: campaignId,
    org_id: campaign.org_id,
    summary: `Campaign #${campaignId} "${campaign.name}": new artwork "${change.new_name}" ${did}`,
  })
  try {
    const notice = NOTICE[action]
    await fanOutCustomerCampaignNotice({
      orgId: campaign.org_id,
      fallbackUserId: campaign.clerk_user_id,
      type: notice.type,
      title: notice.title,
      body: notice.body(campaign.name, reason),
      href: `/campaigns/${campaignId}`,
    })
  } catch (error) {
    console.error("[creative-changes] Failed to tell the advertiser:", error)
  }
  return { ok: true, value: null }
}

/** Tells the advertiser that we closed their change, and why. Once per change, however often it's called. Never throws. */
async function tellClosed(where: Prisma.CampaignCreativeChangeWhereInput): Promise<void> {
  try {
    const closed = await prisma.campaignCreativeChange.findMany({
      where: { AND: [where, { status: "cancelled", review_reason: { not: null } }] },
      include: { campaign: { select: { id: true, name: true, org_id: true, clerk_user_id: true, ends_on: true } } },
    })
    if (closed.length === 0) return
    const notices: Notice[] = []
    for (const { id, new_name, review_reason, campaign } of closed) {
      const members = campaign.org_id == null ? [] : await listOrgMemberIdsWithPermission(campaign.org_id, "campaigns:read")
      // This one is tried again for a week, and when it closed isn't saved. Who joined after the last day has no use for it.
      // Someone who was removed and came back can still get it: their row keeps its first date, and nothing says when they rejoined.
      const newcomers =
        review_reason === FLIGHT_OVER && campaign.ends_on
          ? await prisma.advertiserMember.findMany({
              where: { clerk_user_id: { in: members }, created_at: { gte: new Date(`${toDayIso(campaign.ends_on)}T24:00:00+03:00`) } },
              select: { clerk_user_id: true },
            })
          : []
      const isNew = new Set(newcomers.map((m) => m.clerk_user_id))
      const text = {
        title: "New artwork cancelled",
        body: `We cancelled the new artwork "${new_name}" for "${campaign.name}". ${review_reason} The file is still in your Media Manager.`,
        href: `/campaigns/${campaign.id}`,
      }
      for (const clerkUserId of members.length > 0 ? members.filter((id) => !isNew.has(id)) : campaign.clerk_user_id ? [campaign.clerk_user_id] : []) {
        notices.push({
          kind: "campaign_artwork_closed", subject: `change:${id}`, audience: "customer", clerkUserId,
          orgId: campaign.org_id, campaignId: campaign.id, inbox: text, push: text,
        })
      }
    }
    // Loaded here because it brings the email code with it.
    const { sendNotices } = await import("@/lib/notifications/send-once")
    await sendNotices(notices)
  } catch (error) {
    console.error("[creative-changes] Failed to tell the advertiser their change was closed:", error)
  }
}

/** Closes changes whose flight is over and tells their advertisers. Safe to run any number of times: a notice that
 * failed is tried again for a week. */
export async function closeEndedChanges(now: Date = new Date()): Promise<number> {
  const today = new Date(nairobiDay(now))
  const closed = await closeOpenChanges(prisma, { campaign: { ends_on: { lt: today } } }, FLIGHT_OVER)
  await tellClosed({ review_reason: FLIGHT_OVER, campaign: { ends_on: { gte: new Date(today.getTime() - 7 * 86_400_000) } } })
  return closed
}

