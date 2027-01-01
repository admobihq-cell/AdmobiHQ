import type { NextResponse } from "next/server"

import {
  bookableMarkets,
  CAMPAIGN_COPY_LABELS,
  campaignCopyModes,
  campaignDayparts,
  DEFAULT_SLOT_SECONDS,
  nairobiDay,
  slotUnits,
  toDayIso,
  type CampaignCopyDto,
  type CampaignCopyMode,
} from "@workspace/ops-contracts"

import { AccountRestrictedError, assertOrgMayAct, restrictedResponse } from "@/lib/access/restrictions"
import { jsonError } from "@/lib/api-utils"
import { toCampaignDto } from "@/lib/campaigns/campaign-dto"
import { attachedVideoTooLong, CAMPAIGN_DETAIL_INCLUDE, missingCampaignCreatives, OPEN_CHANGE, type CampaignDetail } from "@/lib/campaigns/campaign-store"
import { lockOrg } from "@/lib/payments/funding"
import { prisma } from "@/lib/prisma"
import { loadCells, lockCampaign } from "@/lib/slots/slot-store"

/**
 * All a copy takes from the original, besides its artwork. Never spread the row instead: a copy that took
 * `funded_at` or `status` would look paid or approved. A test fails when a new column isn't sorted into one list or
 * the other.
 */
export const COPIED_FIELDS = [
  "name", "objective", "market", "corridors", "format", "notes",
  // What they plan to spend, not money: it is paid again when the copy is sent for review.
  "budget_kes",
  "slot_seconds", "dayparts", "bikes", "bike_sides", "contact_name", "contact_email", "contact_phone",
] as const

/** Statuses whose dates a new extension has to come after. */
const IN_LINE = ["submitted", "changes_requested", "approved"]
const DAY_MS = 86_400_000

const dayDate = (day: string) => new Date(`${day}T00:00:00Z`)
const iso = (date: Date | null) => (date ? toDayIso(date) : null)

/**
 * Copies a campaign into a new draft that goes through payment and review like any other. Extend and add budget
 * also link it to the first campaign of the group, and hand back the draft of the same kind if one is open.
 */
export async function copyCampaign(
  actor: { orgId: number; userId: string },
  sourceId: number,
  mode: CampaignCopyMode,
): Promise<{ copy: CampaignCopyDto; error?: undefined } | { copy?: undefined; error: NextResponse }> {
  let done
  try {
    done = await prisma.$transaction(
      async (tx) => {
        // Every copy in the organization waits here, so a double click finds the first one's draft.
        await lockOrg(tx, actor.orgId)
        const org = await tx.advertiserOrg.findUnique({ where: { id: actor.orgId }, select: { deleted_at: true } })
        if (!org || org.deleted_at) return { error: jsonError("This organization was deleted", 409) }
        await assertOrgMayAct(actor.orgId, tx)
        const source = await lockCampaign(tx, sourceId)
        const today = nairobiDay(new Date())
        const from = { status: source.status, starts_on: iso(source.starts_on), ends_on: iso(source.ends_on) }
        if (!campaignCopyModes(from, today).includes(mode)) {
          return { error: jsonError(`${CAMPAIGN_COPY_LABELS[mode]} only works while a campaign is approved and hasn't ended. Use Duplicate to run it again.`, 409) }
        }

        const rootId = source.continues_campaign_id ?? source.id
        let dates: { starts_on: Date | null; ends_on: Date | null } = { starts_on: null, ends_on: null }
        if (mode === "add_budget") {
          dates = { starts_on: dayDate(from.starts_on! > today ? from.starts_on! : today), ends_on: source.ends_on }
        } else if (mode === "extend") {
          const last = await tx.campaign.aggregate({
            where: { OR: [{ id: rootId }, { continues_campaign_id: rootId }], org_id: actor.orgId, status: { in: IN_LINE } },
            _max: { ends_on: true },
          })
          dates.starts_on = new Date(last._max.ends_on!.getTime() + DAY_MS)
        }

        if (mode !== "duplicate") {
          const open = await tx.campaign.findFirst({
            where: {
              org_id: actor.orgId,
              continues_campaign_id: rootId,
              continues_mode: mode,
              status: "draft",
              // The link only says which group. Budget for an extension is about other days than budget for the original.
              ...(mode === "add_budget" ? { ends_on: source.ends_on } : {}),
            },
            orderBy: { id: "desc" },
          })
          if (open) {
            if (open.starts_on && toDayIso(open.starts_on) < today) {
              const ends_on = open.ends_on && open.ends_on >= dates.starts_on! ? open.ends_on : null
              await tx.campaign.update({ where: { id: open.id }, data: { starts_on: dates.starts_on, ends_on } })
            }
            return { id: open.id, existing: true, source, guessedBikes: false, notBefore: mode === "extend" ? dates.starts_on : null }
          }
        }

        const artwork = await tx.campaignCreative.findMany({ where: { campaign_id: sourceId }, orderBy: { id: "asc" } })
        // Older apps saved no number of bikes, and then neither the space nor the price is checked.
        const guessedBikes = source.format !== "taxi_top" && source.bikes == null
        const made = await tx.campaign.create({
          data: {
            ...(Object.fromEntries(COPIED_FIELDS.map((field) => [field, source[field]])) as Pick<typeof source, (typeof COPIED_FIELDS)[number]>),
            ...(guessedBikes ? { bikes: 1, bike_sides: 1 } : {}),
            ...(mode === "add_budget" ? { budget_kes: null } : {}),
            ...dates,
            org_id: actor.orgId,
            clerk_user_id: actor.userId,
            ...(mode === "duplicate" ? {} : { continues_campaign_id: rootId, continues_mode: mode }),
            creatives: { create: artwork.map(({ media_asset_id, slot }) => ({ media_asset_id, slot })) },
          },
        })
        return { id: made.id, existing: false, source, guessedBikes, notBefore: null }
      },
      { maxWait: 10_000, timeout: 20_000 },
    )
  } catch (error) {
    if (error instanceof AccountRestrictedError) return { error: restrictedResponse(error) }
    throw error
  }
  if (done.error) return { error: done.error }

  const campaign = await prisma.campaign.findUniqueOrThrow({ where: { id: done.id }, include: CAMPAIGN_DETAIL_INCLUDE })
  const warnings = [
    ...(done.guessedBikes ? ["The original doesn't say how many bikes it uses, so this one starts with 1. Check the number."] : []),
    ...(done.notBefore && campaign.starts_on && campaign.starts_on < done.notBefore
      ? ["This draft starts before the last linked campaign ends. Check its dates."]
      : []),
    ...(await whatToCheck(campaign, sourceId)),
  ]
  return { copy: { campaign: toCampaignDto(campaign), existing: done.existing, warnings } }
}

/** Only advice: the same things are checked for real when the draft is paid for. */
async function whatToCheck(campaign: CampaignDetail, sourceId: number): Promise<string[]> {
  const warnings: string[] = []
  const missing = missingCampaignCreatives(campaign.format, campaign.creatives.map((c) => c.media_asset))
  if (missing.length > 0) warnings.push(`It still needs artwork for: ${missing.join(", ")}.`)
  const tooLong = attachedVideoTooLong(campaign)
  if (tooLong) warnings.push(tooLong)
  if (await prisma.campaignCreativeChange.findFirst({ where: { campaign_id: sourceId, ...OPEN_CHANGE }, select: { id: true } })) {
    warnings.push("The original has new artwork on its way. This draft has the artwork that plays now.")
  }

  const markets = bookableMarkets(campaign.market)
  if (campaign.format !== "delivery_bike" && markets.length > 0 && campaign.starts_on && campaign.ends_on && campaign.ends_on >= campaign.starts_on) {
    const cells = await prisma.$transaction((tx) =>
      loadCells(tx, {
        markets,
        dayparts: campaignDayparts(campaign.dayparts),
        from: toDayIso(campaign.starts_on!),
        to: toDayIso(campaign.ends_on!),
        exceptCampaignId: campaign.id,
      }),
    )
    const onePlay = slotUnits(campaign.slot_seconds ?? DEFAULT_SLOT_SECONDS)
    const full = markets.filter((market) => cells.filter((c) => c.market === market).every((c) => c.freeUnits != null && c.freeUnits < onePlay))
    if (full.length > 0) warnings.push(`No space is left on these dates in: ${full.join(", ")}. Pick other areas, times or dates.`)
  }
  return warnings
}
