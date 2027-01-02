import { ORG_SUSPENDED_CODE, type CampaignDto } from "@workspace/ops-contracts"

import { restrictionNow } from "@/lib/access/restrictions"
import { auditFromOpsUser } from "@/lib/audit"
import type { requireOpsPermissionAccess } from "@/lib/api-utils"
import { getOrgNameForOrgId } from "@/lib/advertiser/advertiser-org-name"
import { fanOutCustomerCampaignNotice } from "@/lib/advertiser/advertiser-notify"
import { mintBookingLink } from "@/lib/bookings/booking-links"
import { toCampaignDto } from "@/lib/campaigns/campaign-dto"
import { CAMPAIGN_STOPPED, closeOpenChanges, CREATIVES_INCLUDE } from "@/lib/campaigns/campaign-store"
import { getCustomerEmail, getCustomerName } from "@/lib/customer/customer-clerk"
import { BOOKING_MAIL } from "@/lib/email/config"
import { renderTemplate } from "@/lib/email/render-template"
import { sendEmail } from "@/lib/email/send-email"
import {
  CampaignDecision,
  type CampaignDecisionKind,
} from "@/lib/email/templates/CampaignDecision"
import { flightEnded, lockOrg, unspentBudgetKes } from "@/lib/payments/funding"
import { notifyCreditReleased } from "@/lib/payments/money-notify"
import { prisma } from "@/lib/prisma"
import { liveChannel, publishLive } from "@/lib/realtime"

export type OpsAccess = NonNullable<
  Awaited<ReturnType<typeof requireOpsPermissionAccess>>["access"]
>

export type ReviewOutcome<T> =
  | { ok: true; value: T }
  | { ok: false; status: 400 | 404 | 409; error: string; code?: typeof ORG_SUSPENDED_CODE }

const NOTIFICATION_COPY: Record<
  CampaignDecisionKind,
  { type: string; title: string; body: (campaignName: string, reason?: string | null) => string }
> = {
  approved: {
    type: "campaign_approved",
    title: "Campaign approved",
    body: (name) => `"${name}" is approved and booked for its flight window.`,
  },
  rejected: {
    type: "campaign_rejected",
    title: "Campaign not approved",
    body: (name, reason) => reason || `"${name}" needs changes before it can be approved.`,
  },
  changes_requested: {
    type: "campaign_changes_requested",
    title: "Changes needed",
    body: (name, reason) => reason || `We requested changes before "${name}" can be approved.`,
  },
}

const ORG_SUSPENDED = "This organization is suspended. Lift the suspension first."
const FLIGHT_ENDED = "This campaign's dates have ended, so it can't be approved. Reject it to release the money."

/** One ops review decision on one campaign — status rules, audit row,
 * advertiser inbox + email, and credit release on reject. The single and
 * bulk review routes both go through here so they can't drift apart.
 *
 * Approving is refused while the organization is suspended, and once the last day has passed: both would start
 * something that can't run. Every other decision stays possible. A banned person's paid campaign can be approved.
 *
 * `allowUnapprove: false` (bulk) refuses to walk back an approved campaign;
 * only "submitted" campaigns are reviewable then. */
export async function reviewCampaign(
  access: OpsAccess,
  id: number,
  input: { decision: CampaignDecisionKind; reason?: string },
  opts: { allowUnapprove?: boolean } = {},
): Promise<ReviewOutcome<CampaignDto>> {
  const { decision, reason } = input
  const allowUnapprove = opts.allowUnapprove ?? true

  const existing = await prisma.campaign.findUnique({ where: { id } })
  if (!existing) return { ok: false, status: 404, error: "Not found" }

  // Normal review happens from "submitted". An already-"approved" campaign can
  // only be walked back ("unapprove") — never re-approved through this same
  // no-op path — which is why decision must differ from the current status
  // there. Mirrors the driver-application review.
  const isUnapprove = allowUnapprove && existing.status === "approved" && decision !== "approved"
  if (existing.status !== "submitted" && !isUnapprove) {
    return {
      ok: false,
      status: 409,
      error: `Campaign can't be reviewed while status is "${existing.status}"`,
    }
  }
  if (decision !== "approved" && !reason) {
    return { ok: false, status: 400, error: "A reason is required to reject or request changes" }
  }

  // Conditional on the status read above: an advertiser withdrawing at the same
  // moment (status "cancelled", hold released) must not be overwritten by an
  // approval, which would leave an approved campaign with no money held.
  const { count, closedChanges, refused } = await prisma.$transaction(
    async (tx) => {
      if (decision === "approved") {
        // A suspension takes this lock too, so one placed at this moment is either seen here or comes after.
        if (existing.org_id !== null) {
          await lockOrg(tx, existing.org_id)
          if (await restrictionNow("org", existing.org_id, tx)) return { count: 0, closedChanges: 0, refused: ORG_SUSPENDED }
        }
        if (flightEnded(existing)) return { count: 0, closedChanges: 0, refused: FLIGHT_ENDED }
      }
      const { count } = await tx.campaign.updateMany({
        where: { id, status: existing.status },
        data: {
          status: decision,
          reviewed_at: new Date(),
          reviewed_by_email: access.email,
          review_reason: decision === "approved" ? null : (reason ?? null),
          // Rejection releases the hold into available credit (spec §5.4);
          // changes_requested keeps the campaign funded.
          ...(decision === "rejected" ? { funded_at: null } : {}),
        },
      })
      const closedChanges = count > 0 && isUnapprove ? await closeOpenChanges(tx, { campaign_id: id }, CAMPAIGN_STOPPED) : 0
      return { count, closedChanges, refused: null }
    },
    { maxWait: 10_000, timeout: 20_000 },
  )
  if (refused) return { ok: false, status: 409, error: refused, ...(refused === ORG_SUSPENDED ? { code: ORG_SUSPENDED_CODE } : {}) }
  if (count === 0) {
    return { ok: false, status: 409, error: "The campaign changed while you were reviewing it. Refresh and try again." }
  }
  const updated = await prisma.campaign.findUniqueOrThrow({ where: { id }, include: CREATIVES_INCLUDE })

  // Other ops screens (queue, badge, dashboards) follow the decision. Advertisers hear it
  // through their notifications below. publishLive never throws.
  await publishLive([liveChannel.ops], { topic: "campaign", id, actor: access.userId })

  await auditFromOpsUser(access, {
    action: "update",
    entity_type: "campaign",
    entity_id: id,
    org_id: existing.org_id,
    summary: isUnapprove
      ? `Campaign #${id} "${updated.name}" unapproved (now ${decision.replace(/_/g, " ")})`
      : `Campaign #${id} "${updated.name}" ${decision.replace(/_/g, " ")}`,
  })

  // Notify every active org member with campaigns:read (fire-and-forget).
  try {
    const copy = NOTIFICATION_COPY[decision]
    // One message for both: a second one about the artwork would only repeat this.
    const artworkToo = closedChanges > 0 ? " The new artwork you sent was cancelled too. Add it again if you still want it." : ""
    // Ops may leave out the full stop.
    const withArtwork = (text: string) => (artworkToo && !/[.!?…]["'”’)]*$/.test(text.trim()) ? `${text.trim()}.` : text) + artworkToo
    const body = withArtwork(copy.body(updated.name, updated.review_reason))

    await fanOutCustomerCampaignNotice({
      orgId: updated.org_id,
      fallbackUserId: updated.clerk_user_id,
      type: copy.type,
      title: copy.title,
      body,
      href: `/campaigns/${id}`,
    })

    const contactEmail =
      updated.contact_email ?? (updated.clerk_user_id ? await getCustomerEmail(updated.clerk_user_id) : null)
    if (contactEmail) {
      const html = await renderTemplate(CampaignDecision, {
        name: updated.contact_name ?? (updated.clerk_user_id ? await getCustomerName(updated.clerk_user_id) : null) ?? "there",
        campaignName: updated.name,
        campaignId: id,
        decision,
        reason: updated.review_reason && withArtwork(updated.review_reason),
        url: updated.booked_by_ops_id ? await mintBookingLink(id) : undefined,
        booking: updated.booked_by_ops_id ? { id, name: updated.name } : undefined,
      })
      await sendEmail(contactEmail, copy.title, html, updated.booked_by_ops_id ? BOOKING_MAIL : {})
    }
  } catch (error) {
    console.error("[campaigns/review] Failed to send notifications:", error)
  }

  if (decision === "rejected" && existing.funded_at && updated.org_id != null) {
    const released = await unspentBudgetKes(updated.id, Number(updated.budget_kes ?? 0))
    if (released > 0) {
      await notifyCreditReleased({
        orgId: updated.org_id,
        amountKes: released,
        campaign: { id: updated.id, name: updated.name },
        reason: "rejected",
      })
    }
  }

  return {
    ok: true,
    value: toCampaignDto(updated, undefined, await getOrgNameForOrgId(updated.org_id)),
  }
}
