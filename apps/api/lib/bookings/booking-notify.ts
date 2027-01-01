import { formatKes, toDayIso } from "@workspace/ops-contracts"
import { flightRange } from "@workspace/ops-contracts/campaign-flight"
import type { Campaign } from "@prisma/client"

import { mintClaimLink } from "@/lib/bookings/booking-claim"
import { mintBookingLink } from "@/lib/bookings/booking-links"
import { renderTemplate } from "@/lib/email/render-template"
import { BOOKING_MAIL } from "@/lib/email/config"
import { sendAdminEmail, sendEmail } from "@/lib/email/send-email"
import { reviewUrl } from "@/lib/email/templates/AdminAlert"
import { BookingInvite } from "@/lib/email/templates/BookingInvite"
import { MoneyUpdate } from "@/lib/email/templates/MoneyUpdate"
import { artworkNeeded, attachedVideoTooLong, CREATIVES_INCLUDE } from "@/lib/campaigns/campaign-store"
import { prisma } from "@/lib/prisma"
import { notifyOpsStaffAlert } from "@/lib/push/ops-alerts"

/** Notices about bookings ops made. Like money-notify, none of these throws: the booking or payment is
 * already saved, and a mail outage must not undo it. */
async function safely<T>(label: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn()
  } catch (error) {
    console.error(`[booking-notify] ${label} failed:`, error)
    return null
  }
}

export const holdLabel = (until: Date) =>
  new Intl.DateTimeFormat("en-KE", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Africa/Nairobi" }).format(until)

/** Tells the campaigns team, on their phones and by email. */
export function alertOpsBooking(campaignId: number, title: string, body: string): Promise<unknown> {
  return Promise.all([
    safely("alertOpsBooking:push", () =>
      notifyOpsStaffAlert({ type: "campaign_submission", entityId: campaignId, submitterName: title, title, body }),
    ),
    safely("alertOpsBooking:email", async () =>
      sendAdminEmail(
        title,
        await renderTemplate(MoneyUpdate, { title, body, cta: { label: "Open campaign", href: reviewUrl(`/campaigns/${campaignId}`) } }),
        "campaign_submission",
      ),
    ),
  ])
}

/** The booking email with its link. True when it went out. */
export async function emailBookingLink(campaign: Campaign, company: string, url: string): Promise<boolean> {
  const to = campaign.contact_email
  if (!to) return false
  const sent = await safely("emailBookingLink", async () =>
    sendEmail(
      to,
      `Your Admobi booking: ${campaign.name}`,
      await renderTemplate(BookingInvite, {
        name: campaign.contact_name ?? "there",
        company,
        campaignName: campaign.name,
        areas: campaign.market ?? "",
        dates: flightRange(campaign.starts_on && toDayIso(campaign.starts_on), campaign.ends_on && toDayIso(campaign.ends_on)),
        amount: formatKes(Number(campaign.budget_kes ?? 0)),
        heldUntil: campaign.ops_hold_until ? holdLabel(campaign.ops_hold_until) : "you pay",
        url,
        booking: { id: campaign.id, name: campaign.name },
      }),
      BOOKING_MAIL,
    ),
  )
  return sent?.success ?? false
}

/** A plain notice to the booking's contact. With no email on file, ops is asked to call instead. */
export async function tellBookingContact(
  campaign: Pick<Campaign, "id" | "name" | "contact_email" | "contact_name" | "contact_phone">,
  notice: { title: string; body: string; cta?: { label: string; href: string } },
): Promise<void> {
  const to = campaign.contact_email
  if (!to) {
    await alertOpsBooking(
      campaign.id,
      `Call ${campaign.contact_name ?? "the customer"}${campaign.contact_phone ? ` on ${campaign.contact_phone}` : ""}`,
      `They have no email on file for "${campaign.name}". Tell them: ${notice.body}`,
    )
    return
  }
  await safely("tellBookingContact", async () => sendEmail(to, `${notice.title}: ${campaign.name}`, await renderTemplate(MoneyUpdate, { ...notice, booking: { id: campaign.id, name: campaign.name } }), BOOKING_MAIL))
}

/** Money arrived but the campaign couldn't use it: cancelled, already paid, short, or its space is gone. */
export async function alertBookingNotApplied(campaign: { id: number; name: string }, amountKes: number): Promise<void> {
  await alertOpsBooking(
    campaign.id,
    `Payment not used: ${campaign.name}`,
    `${formatKes(amountKes)} arrived for this booking but didn't pay for it. The money is in the customer's balance: rebook them or refund it.`,
  )
}

/** Money came in through the booking link, but we aren't starting the campaign now. Whoever holds the link isn't told why. */
export async function tellBookingPaymentWaits(campaignId: number, amountKes: number): Promise<void> {
  await safely("tellBookingPaymentWaits", async () => {
    const campaign = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } })
    await tellBookingContact(campaign, {
      title: "We received your payment",
      body: `${formatKes(amountKes)} for ${campaign.name} has arrived. Someone from Admobi will be in touch about the next step.`,
    })
  })
}

/** For finance, when `tellBookingPaymentWaits` is sent: who was promised a call, and how to reach them. */
export async function bookingContactToReach(campaignId: number): Promise<string> {
  const c = await safely("bookingContactToReach", () =>
    prisma.campaign.findUnique({ where: { id: campaignId }, select: { contact_name: true, contact_email: true, contact_phone: true } }),
  )
  const told = c?.contact_email ? "We told them someone from Admobi will be in touch" : "They haven't heard from us"
  const ways = [c?.contact_email, c?.contact_phone].filter(Boolean).join(" or ")
  if (!ways) return `Please contact the person who booked: their details are on the page of campaign #${campaignId}.`
  return `${told}, so please contact ${c?.contact_name ?? "the person who booked"}: ${ways}.`
}

/** The booking is paid for: the lead is won, and the customer hears what's next. */
export async function afterBookingPaid(campaignId: number, { needsArtwork }: { needsArtwork: boolean }): Promise<void> {
  await safely("afterBookingPaid", async () => {
    const campaign = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId }, include: CREATIVES_INCLUDE })
    if (campaign.lead_id) await prisma.lead.updateMany({ where: { id: campaign.lead_id }, data: { status: "won" } })
    if (needsArtwork) {
      await tellBookingContact(campaign, {
        title: "You're booked. Now send your artwork",
        body: attachedVideoTooLong(campaign)
          ? `${campaign.name} is paid for and its space is yours. Before it can run, we need ${artworkNeeded(campaign).join(", ")}. Change it on your booking page, or reply with the file and we'll do it for you.`
          : `${campaign.name} is paid for and its space is yours. Upload your artwork from your booking page, or reply with the files and we'll add them. It can't run until we have them.`,
        cta: { label: "Add artwork", href: await mintBookingLink(campaignId) },
      })
    }
    if (campaign.org_id && campaign.contact_email) await emailClaimLink(campaign.org_id, campaign.contact_email, campaign)
  })
}

/** The email that hands over the organization ops made for a booking. */
export async function claimEmail(campaign: Pick<Campaign, "id" | "name">, href: string) {
  return {
    subject: "Track your Admobi campaign",
    html: await renderTemplate(MoneyUpdate, {
      title: "Track your campaign",
      body: `Create an account with this email address to follow ${campaign.name}, see its reports and download your receipts. It's optional: your campaign runs either way.`,
      cta: { label: "Create your account", href },
      booking: { id: campaign.id, name: campaign.name },
    }),
    options: BOOKING_MAIL,
  }
}

/** "Track your campaign": null when someone already has an account there. True when it went out. */
export async function emailClaimLink(orgId: number, email: string, campaign: Pick<Campaign, "id" | "name">): Promise<boolean> {
  const sent = await safely("emailClaimLink", async () => {
    const href = await mintClaimLink(orgId, email)
    if (!href) return null
    const { subject, html, options } = await claimEmail(campaign, href)
    return sendEmail(email, subject, html, options)
  })
  return sent?.success ?? false
}
