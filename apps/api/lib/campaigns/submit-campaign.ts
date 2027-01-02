import type { Prisma } from "@prisma/client"

import { fanOutCustomerCampaignNotice } from "@/lib/advertiser/advertiser-notify"
import { auditFromCustomerUser, auditPublic } from "@/lib/audit"
import { mintBookingLink } from "@/lib/bookings/booking-links"
import { artworkNeeded, attachedVideoTooLong, CREATIVES_INCLUDE } from "@/lib/campaigns/campaign-store"
import { getCustomerEmail, getCustomerName } from "@/lib/customer/customer-clerk"
import { BOOKING_MAIL } from "@/lib/email/config"
import { renderTemplate } from "@/lib/email/render-template"
import { sendAdminEmail, sendEmail } from "@/lib/email/send-email"
import { AdminAlert, reviewUrl } from "@/lib/email/templates/AdminAlert"
import { CampaignSubmitted } from "@/lib/email/templates/CampaignSubmitted"
import { prisma } from "@/lib/prisma"
import { liveChannel, publishLive } from "@/lib/realtime"
import { notifyOpsStaffAlert } from "@/lib/push/ops-alerts"

type Db = Prisma.TransactionClient | typeof prisma

export type SubmittedCampaign = Prisma.CampaignGetPayload<{ include: typeof CREATIVES_INCLUDE }>

/** The DB half of a submission. Run it in the same transaction that funds the
 * campaign, so a funded campaign can never be left sitting in draft (spec §5.1). */
export function markCampaignSubmitted(db: Db, campaignId: number): Promise<SubmittedCampaign> {
  return db.campaign.update({
    where: { id: campaignId },
    data: {
      status: "submitted",
      submitted_at: new Date(),
      // Clear the previous decision note: it described the version being
      // replaced, and leaving it would show a stale rejection reason on a
      // campaign that is now awaiting review.
      review_reason: null,
    },
    include: CREATIVES_INCLUDE,
  })
}

const PAID_AND_BOOKED = "Your campaign is paid for and its space is booked."
export const ARTWORK_NEEDED = `${PAID_AND_BOOKED} Send us your artwork so we can review it.`

/** The reason is a reviewer's own words, not what `markAwaitingArtwork` writes. */
export const isReviewersReason = (reason: string | null) => reason !== null && !reason.startsWith(PAID_AND_BOOKED)

/** A paid ops booking whose artwork is missing, or is a video longer than the ad. `changes_requested` already keeps the money and the space, stays
 * editable and can't run, which is exactly what waiting for artwork means. */
export async function markAwaitingArtwork(db: Db, campaignId: number) {
  const campaign = await db.campaign.findUniqueOrThrow({ where: { id: campaignId }, include: CREATIVES_INCLUDE })
  const review_reason = attachedVideoTooLong(campaign)
    ? `${PAID_AND_BOOKED} Before we can review it, we need ${artworkNeeded(campaign).join(", ")}.`
    : ARTWORK_NEEDED
  return db.campaign.update({ where: { id: campaignId }, data: { status: "changes_requested", review_reason } })
}

/** Audit + advertiser/ops notices, after commit. Never throws: the submission
 * is already committed, and a dead Expo token or a Resend hiccup must not turn
 * it into a 500. */
export async function announceCampaignSubmitted(
  campaign: SubmittedCampaign,
  /** Null when it was paid or sent from a booking link: there is no account behind it. */
  actor: { userId: string | null },
): Promise<void> {
  const id = campaign.id
  // First, and outside the try below: the review queue must hear about it even if the
  // advertiser notices or emails fail. publishLive never throws.
  await publishLive([liveChannel.ops], { topic: "review-queue", id, ...(actor.userId ? { actor: actor.userId } : {}) })
  try {
    const event = {
      action: "update",
      entity_type: "campaign",
      entity_id: id,
      summary: `Campaign #${id} "${campaign.name}" submitted for review`,
    }
    if (actor.userId) await auditFromCustomerUser(actor.userId, event)
    else await auditPublic({ ...event, app: "api", org_id: campaign.org_id })
  } catch (error) {
    console.error("[submit-campaign] Failed to write audit event:", error)
  }

  try {
    const contactEmail = campaign.contact_email ?? (actor.userId ? await getCustomerEmail(actor.userId) : null)
    const name = campaign.contact_name ?? (actor.userId ? await getCustomerName(actor.userId) : null) ?? "there"
    const budget = campaign.budget_kes?.toString() ?? "—"

    // Before the emails: a mail failure must not keep the review from ops.
    await notifyOpsStaffAlert({
      type: "campaign_submission",
      entityId: id,
      submitterName: campaign.name,
      submitterCompany: campaign.funded_at ? `${name} · Funded KES ${budget}` : name,
    })

    await fanOutCustomerCampaignNotice({
      orgId: campaign.org_id,
      fallbackUserId: actor.userId,
      type: "campaign_submitted",
      title: "Campaign submitted",
      body: `We're reviewing "${campaign.name}" — this usually takes a day or two.`,
      href: `/campaigns/${id}`,
      ...(actor.userId ? { actorUserId: actor.userId } : {}),
    })

    if (contactEmail) {
      const html = await renderTemplate(CampaignSubmitted, {
        name,
        campaignName: campaign.name,
        url: campaign.booked_by_ops_id ? await mintBookingLink(id) : undefined,
        booking: campaign.booked_by_ops_id ? { id, name: campaign.name } : undefined,
      })
      await sendEmail(contactEmail, "We got your Admobi campaign", html, campaign.booked_by_ops_id ? BOOKING_MAIL : {}).catch((error) => console.error("[submit-campaign] Confirmation email failed:", error))
    }

    const adminHtml = await renderTemplate(AdminAlert, {
      type: "campaign-submission",
      submitterName: name,
      submitterEmail: contactEmail || "No email on file",
      submitterPhone: campaign.contact_phone || undefined,
      submitterCity: campaign.market || undefined,
      additionalInfo: `Campaign #${id} — ${campaign.format}, budget KES ${budget}`,
      reviewUrl: reviewUrl(`/campaigns/${id}`),
    })
    await sendAdminEmail(`Campaign ready for review: ${campaign.name}`, adminHtml, "campaign_submission")
  } catch (error) {
    console.error("[submit-campaign] Failed to send notifications:", error)
  }
}

/** Submit outside any caller transaction: mark, then announce. */
export async function submitCampaign(campaignId: number, actor: { userId: string | null }): Promise<SubmittedCampaign> {
  const campaign = await markCampaignSubmitted(prisma, campaignId)
  await announceCampaignSubmitted(campaign, actor)
  return campaign
}
