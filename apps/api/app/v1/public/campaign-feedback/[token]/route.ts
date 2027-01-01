import { after, NextResponse } from "next/server"

import { campaignFeedbackSchema, LOW_FEEDBACK_SCORE, type PublicCampaignFeedbackDto } from "@workspace/ops-contracts"

import { jsonError, parseJsonBody } from "@/lib/api-utils"
import { linkWriteRefusal } from "@/lib/bookings/public-booking"
import { prisma } from "@/lib/prisma"
import { checkRateLimit } from "@/lib/rate-limit"
import { hashAccessToken } from "@/lib/support/support-token"

type Params = { params: Promise<{ token: string }> }

const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" }

/** The link is the credential: one person, one campaign. Unknown, expired and deleted all get the same 404. */
async function open(req: Request, params: Params["params"]) {
  const limited = await checkRateLimit(req, "feedback-link", { limit: 60, windowSeconds: 60 })
  if (limited) return { error: limited }
  const request = await prisma.campaignFeedback.findUnique({
    where: { token_hash: hashAccessToken((await params).token) },
    select: { id: true, submitted_at: true, expires_at: true, campaign: { select: { id: true, name: true, org_id: true, org: { select: { deleted_at: true } } } } },
  })
  if (!request || request.expires_at <= new Date() || !request.campaign.org || request.campaign.org_id === null || request.campaign.org.deleted_at) {
    console.warn("[authz] feedback link not found")
    return { error: jsonError("This link no longer works.", 404) }
  }
  return { request, orgId: request.campaign.org_id }
}

/** Saves nothing: mail scanners open links by themselves. */
export async function GET(req: Request, { params }: Params) {
  const { request, error } = await open(req, params)
  if (error) return error
  return NextResponse.json({ campaignName: request.campaign.name, answered: request.submitted_at !== null } satisfies PublicCampaignFeedbackDto, { headers: HEADERS })
}

/** One answer per link. A second one gets 409 and changes nothing. */
export async function POST(req: Request, { params }: Params) {
  const { request, orgId, error } = await open(req, params)
  if (error) return error
  const limited = await checkRateLimit(req, "feedback-answer", { limit: 10, windowSeconds: 60, identifier: String(request.id) })
  if (limited) return limited
  const refused = await linkWriteRefusal(orgId)
  if (refused) return refused
  const parsed = await parseJsonBody(req, campaignFeedbackSchema)
  if ("error" in parsed) return parsed.error
  const { score, comment } = parsed.data

  // The condition is in the write, so of two at once only one is saved.
  const { count } = await prisma.campaignFeedback.updateMany({
    where: { id: request.id, submitted_at: null },
    data: { score, comment: comment || null, submitted_at: new Date() },
  })
  if (count === 0) return jsonError("You already answered this. Thank you.", 409)

  if (score <= LOW_FEEDBACK_SCORE) {
    const { id, name } = request.campaign
    const tell = async () => {
      const { alertOpsBooking } = await import("@/lib/bookings/booking-notify")
      await alertOpsBooking(id, `Low score: ${name}`, `A customer gave "${name}" ${score} out of 5.${comment ? ` They wrote: ${comment}` : ""}`)
    }
    try {
      after(tell)
    } catch {
      // No request scope (tests).
      await tell()
    }
  }
  return NextResponse.json({ campaignName: request.campaign.name, answered: true } satisfies PublicCampaignFeedbackDto, { headers: HEADERS })
}
