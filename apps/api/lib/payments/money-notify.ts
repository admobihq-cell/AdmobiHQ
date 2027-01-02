import { orgDisplayName } from "@workspace/ops-contracts"
/**
 * Every money notice (spec §6.1, IDs A1–A10, O2–O7, D1–D3) goes through here.
 * Callers invoke these only after a status UPDATE actually changed a row, and
 * after commit. Each function swallows and logs its own errors: a dead push
 * token or a Resend outage must never undo or fail a money mutation.
 */
import {
  listOrgMemberIdsWithPermission,
  notifyCustomerUsers,
} from "@/lib/advertiser/advertiser-notify"
import { getCustomerEmail } from "@/lib/customer/customer-clerk"
import { getDriverEmail } from "@/lib/driver/driver-clerk"
import { BOOKING_MAIL } from "@/lib/email/config"
import { renderTemplate } from "@/lib/email/render-template"
import { sendAdminEmail, sendEmail } from "@/lib/email/send-email"
import { DriverPayout } from "@/lib/email/templates/DriverPayout"
import { MoneyUpdate } from "@/lib/email/templates/MoneyUpdate"
import { PaymentReceipt, formatKes } from "@/lib/email/templates/PaymentReceipt"
import { notifyDriver } from "@/lib/driver/notify-driver"
import { bookingLinkFor } from "@/lib/bookings/booking-links"
import { standingText, type DocumentStanding } from "@/lib/billing/documents"
import { attachedVideoTooLong, CREATIVES_INCLUDE } from "@/lib/campaigns/campaign-store"
import { sendNotices } from "@/lib/notifications/send-once"
import { prisma } from "@/lib/prisma"
import { notifyOpsStaffAlert } from "@/lib/push/ops-alerts"
import { liveChannel, publishLive } from "@/lib/realtime"
import { refusalMessage, type SlotRefusal } from "@/lib/slots/slot-store"

type CampaignRef = { id: number; name: string }

const BILLING_HREF = "/billing"
const DOCUMENTS_HREF = "/billing?tab=invoices"
const OPS_FINANCES_HREF = "/(ops)/finances"
const DRIVER_EARNINGS_HREF = "/earnings"

async function safely(label: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn()
  } catch (error) {
    console.error(`[money-notify] ${label} failed:`, error)
  }
}

const kes = (amount: number) => `KES ${formatKes(amount)}`

function channelLabel(channel: string | null): string {
  if (channel === "mobile_money") return "M-Pesa"
  if (channel === "card") return "Card"
  if (channel === "bank_transfer" || channel === "bank") return "Bank transfer"
  return channel ?? "Paystack"
}

/** Where to write to an organization nobody has an account for: its billing address, else the
 * contact on its latest campaign. */
async function orgContactEmail(orgId: number): Promise<string | null> {
  const org = await prisma.advertiserOrg.findUnique({
    where: { id: orgId },
    select: {
      billing_email: true,
      campaigns: { where: { contact_email: { not: null } }, orderBy: { id: "desc" }, take: 1, select: { contact_email: true } },
    },
  })
  return org?.billing_email?.trim() || org?.campaigns[0]?.contact_email?.trim() || null
}

/** Payer + org billing address, deduplicated case-insensitively. */
async function receiptAddresses(orgId: number, payerUserId: string | null): Promise<string[]> {
  const [payer, org] = await Promise.all([
    payerUserId ? getCustomerEmail(payerUserId) : Promise.resolve(null),
    prisma.advertiserOrg.findUnique({ where: { id: orgId }, select: { billing_email: true } }),
  ])
  const seen = new Set<string>()
  const out: string[] = []
  for (const address of [payer, org?.billing_email]) {
    const trimmed = address?.trim()
    if (!trimmed || seen.has(trimmed.toLowerCase())) continue
    seen.add(trimmed.toLowerCase())
    out.push(trimmed)
  }
  if (!out.length) {
    const contact = await orgContactEmail(orgId)
    if (contact) out.push(contact)
  }
  return out
}

async function noticeBillingReaders(
  orgId: number,
  input: { type: string; title: string; body: string; href?: string },
  /** The campaign it's about, so an emailed notice can link to its booking page. */
  campaignId?: number,
) {
  const ids = await listOrgMemberIdsWithPermission(orgId, "billing:read")
  if (!ids.length) return emailOrgContact(orgId, input, campaignId)
  await notifyCustomerUsers(ids, { orgId, href: BILLING_HREF, ...input })
}

/** An organization ops made for a customer has no members, so every inbox notice would reach nobody. */
async function emailOrgContact(orgId: number, input: { title: string; body: string }, campaignId?: number) {
  // Someone is in it, they just can't see billing: not ours to email about money.
  if (await prisma.advertiserMember.count({ where: { org_id: orgId, removed_at: null } })) return
  const to = await orgContactEmail(orgId)
  if (!to) return
  const link = campaignId ? await bookingLinkFor(campaignId) : null
  await sendEmail(
    to,
    input.title,
    await renderTemplate(MoneyUpdate, {
      title: input.title,
      body: input.body,
      ...(link ? { cta: { label: "View your booking", href: link } } : {}),
      ...(campaignId ? { booking: { id: campaignId } } : {}),
    }),
    BOOKING_MAIL,
  )
}

/** Inbox row only, no push (spec channel "Inbox"). */
async function inboxOnly(
  userIds: string[],
  orgId: number,
  input: { type: string; title: string; body: string; href: string },
) {
  const unique = [...new Set(userIds)].filter(Boolean)
  if (!unique.length) return
  await prisma.customerNotification.createMany({
    data: unique.map((clerk_user_id) => ({ clerk_user_id, org_id: orgId, ...input })),
  })
  await publishLive(unique.map(liveChannel.user), { topic: "notification", type: input.type })
}

// ---------------------------------------------------------------- advertiser

/** A1 (campaign: receipt email only — the submit notice follows) | A2 (top-up). */
export function notifyPaymentReceived(p: {
  orgId: number
  payerUserId: string | null
  amountKes: number
  channel: string | null
  invoiceNumber: string
  campaign: CampaignRef | null
  /** Paid from a booking link, and kept in the balance instead of starting the campaign. */
  heldBack?: boolean
}): Promise<void> {
  const payer = safely("notifyPaymentReceived", async () => {
    const to = await receiptAddresses(p.orgId, p.payerUserId)
    if (to.length) {
      // Nobody signed in to pay it: it came from a booking page.
      const booking = p.campaign && !p.payerUserId ? p.campaign : null
      const html = await renderTemplate(PaymentReceipt, {
        amountKes: p.amountKes,
        method: channelLabel(p.channel),
        invoiceNumber: p.invoiceNumber,
        campaignName: p.campaign?.name ?? null,
        paidAt: new Date(),
        ...(booking ? { booking, url: (await bookingLinkFor(booking.id)) ?? undefined } : {}),
      })
      const subject = `Receipt: ${kes(p.amountKes)} for ${p.campaign?.name ?? "account top-up"}`
      await sendEmail(to, subject, html, booking ? BOOKING_MAIL : {})
    }
    const added = { type: "payment_received", title: "Payment received", body: `${kes(p.amountKes)} added to your balance.` }
    if (!p.campaign) await noticeBillingReaders(p.orgId, added)
    else if (p.heldBack) {
      // Only people who can open the balance. The contact hears it from `tellBookingPaymentWaits`.
      const ids = await listOrgMemberIdsWithPermission(p.orgId, "billing:read")
      if (ids.length) await notifyCustomerUsers(ids, { orgId: p.orgId, href: BILLING_HREF, ...added })
    }
  })
  // O1: every settled payment reaches the admins too. Separate from the payer
  // notices so a failed receipt email can't swallow it.
  const ops = safely("notifyPaymentReceived:ops", async () => {
    const org = await prisma.advertiserOrg.findUnique({ where: { id: p.orgId }, select: { name: true, deleted_at: true } })
    await alertOpsFinance({
      title: `Payment received: ${kes(p.amountKes)} from ${org ? orgDisplayName(org) : `org #${p.orgId}`}`,
      body: `${channelLabel(p.channel)} payment for ${p.campaign?.name ?? "an account top-up"}. Invoice ${p.invoiceNumber}.`,
      email: true,
    })
  })
  // Open Billing screens (advertiser) and the ops ledger refresh, whether or not a row was written.
  const live = publishLive([liveChannel.org(p.orgId), liveChannel.ops], { topic: "payment" })
  return Promise.all([payer, ops, live]).then(() => undefined)
}

/** An invoice ops sent was paid online. None of it is balance, so nothing here may say so. */
export function notifyDocumentPaid(p: {
  orgId: number
  payerUserId: string | null
  amountKes: number
  channel: string | null
  paidAt: Date
  document: Pick<DocumentStanding, "id" | "number" | "status" | "overpaidKes">
}): Promise<void> {
  const { number, status, overpaidKes } = p.document
  const isVoid = status === "void"
  const receipt = safely("notifyDocumentPaid:receipt", async () => {
    const to = await receiptAddresses(p.orgId, p.payerUserId)
    if (!to.length) return
    const html = await renderTemplate(PaymentReceipt, {
      amountKes: p.amountKes,
      method: channelLabel(p.channel),
      invoiceNumber: number,
      campaignName: `Invoice ${number}`,
      paidAt: p.paidAt,
    })
    await sendEmail(to, `Receipt: ${kes(p.amountKes)} for invoice ${number}`, html)
  })
  const inbox = safely("notifyDocumentPaid:inbox", () =>
    noticeBillingReaders(p.orgId, {
      type: "payment_received",
      title: "Payment received",
      body: `${kes(p.amountKes)} paid on invoice ${number}.${
        isVoid
          ? " The invoice was cancelled before your payment arrived, so our team will contact you."
          : overpaidKes > 0
            ? ` That is ${kes(overpaidKes)} more than was owed, so our team will contact you.`
            : ""
      }`,
      href: DOCUMENTS_HREF,
    }),
  )
  const ops = safely("notifyDocumentPaid:ops", async () => {
    const org = await prisma.advertiserOrg.findUnique({ where: { id: p.orgId }, select: { name: true, deleted_at: true } })
    const from = org ? orgDisplayName(org) : `org #${p.orgId}`
    const problem = isVoid || overpaidKes > 0
    await alertOpsFinance({
      title: isVoid
        ? `Check this payment: ${kes(p.amountKes)} on ${number}, which is void`
        : overpaidKes > 0
          ? `Check this payment: ${number} is overpaid by ${kes(overpaidKes)}`
          : `Payment received: ${kes(p.amountKes)} from ${from}`,
      body: `${channelLabel(p.channel)} payment from ${from} for invoice ${number}.${
        problem ? " It is recorded on the invoice, not in their balance. To send money back, refund it in the Paystack dashboard; it then comes off the invoice by itself." : ""
      }`,
      email: true,
    })
  })
  const channels = [liveChannel.org(p.orgId), liveChannel.ops]
  // `id` is the invoice it paid, not the payment. Only invoice payments carry one.
  const live = [publishLive(channels, { topic: "payment", id: p.document.id }), publishLive(channels, { topic: "billing-document", id: p.document.id })]
  return Promise.all([receipt, inbox, ops, ...live]).then(() => undefined)
}

/** The customer answered a quote: ops makes the invoice, or follows up. */
export function notifyQuoteAnswered(p: {
  orgId: number
  document: { id: number; number: string }
  decision: "accepted" | "declined"
  reason: string | null
}): Promise<void> {
  return safely("notifyQuoteAnswered", async () => {
    const org = await prisma.advertiserOrg.findUnique({ where: { id: p.orgId }, select: { name: true, deleted_at: true } })
    await alertOpsFinance({
      title: `Quote ${p.document.number} ${p.decision} by ${org ? orgDisplayName(org) : `org #${p.orgId}`}`,
      body: p.decision === "accepted" ? "Convert it to an invoice in Finances." : p.reason ? `Their reason: ${p.reason}` : "They gave no reason.",
      email: true,
    })
    await publishLive([liveChannel.org(p.orgId), liveChannel.ops], { topic: "billing-document", id: p.document.id })
  })
}

/**
 * A quote or invoice ops sent, or a payment ops recorded against one. Billing readers get an inbox
 * row (which also publishes to their live stream) and the org's open Billing screens refresh.
 */
export function notifyBillingDocument(
  doc: { id: number; orgId: number | null; kind: string; number: string },
  event: "sent" | "payment"
): Promise<void> {
  return safely("notifyBillingDocument", async () => {
    if (doc.orgId == null) return
    const noun = doc.kind === "quote" ? "quote" : "invoice"
    await noticeBillingReaders(
      doc.orgId,
      event === "sent"
        ? {
            type: "billing_document_sent",
            title: `New ${noun} ${doc.number}`,
            body: `Admobi sent you ${noun} ${doc.number}. Open Billing to view or download it.`,
            href: "/billing?tab=invoices",
          }
        : {
            type: "billing_document_payment",
            title: `Payment recorded on ${doc.number}`,
            body: `We've recorded a payment against ${noun} ${doc.number}.`,
            href: "/billing?tab=invoices",
          }
    )
    await publishLive([liveChannel.org(doc.orgId)], { topic: "billing-document", id: doc.id })
  })
}

/** A3: paid, but the balance no longer covers the budget. */
export function notifyPaymentNotApplied(p: {
  orgId: number
  amountKes: number
  campaign: CampaignRef
  /** Still needed to fund the campaign; null when the campaign is no longer editable. */
  shortKes?: number | null
  /** The campaign was paid for but couldn't be booked. */
  refusal?: SlotRefusal | null
}): Promise<void> {
  return safely("notifyPaymentNotApplied", async () => {
    // Paid in full and still not submitted: a video longer than the ad stops it, so say that first.
    const campaign = p.shortKes === 0 ? await prisma.campaign.findUnique({ where: { id: p.campaign.id }, include: CREATIVES_INCLUDE }) : null
    const tooLong = campaign && attachedVideoTooLong(campaign)
    await noticeBillingReaders(p.orgId, {
      type: "payment_not_applied",
      title: "Payment received, campaign not submitted",
      body: p.refusal
        ? `${kes(p.amountKes)} is safe in your balance. ${p.campaign.name}: ${refusalMessage(p.refusal)}`
        : p.shortKes == null
        ? `${kes(p.amountKes)} is in your balance. ${p.campaign.name} didn't need it, so it's ready for your next campaign.`
        : p.shortKes
        ? `${kes(p.amountKes)} is in your balance, but ${p.campaign.name} still needs ${kes(p.shortKes)} to be funded. Pay the rest to send it for review.`
        : `${kes(p.amountKes)} is in your balance. ${tooLong ? `${tooLong} Then submit` : "Submit"} ${p.campaign.name} again to use it.`,
      href: `/campaigns/${p.campaign.id}`,
    }, p.campaign.id)
  })
}

/** A4: payer only. */
export function notifyPaymentFailed(p: {
  orgId: number
  payerUserId: string | null
  /** They opened the payment page and left. */
  abandoned?: boolean
  campaign: CampaignRef | null
  /** The invoice it was for, when it wasn't a campaign or top-up. */
  documentNumber?: string | null
}): Promise<void> {
  return safely("notifyPaymentFailed", async () => {
    const title = "Payment didn't go through"
    const body = `Nothing was charged for ${p.documentNumber ? `invoice ${p.documentNumber}` : (p.campaign?.name ?? "your top-up")}. You can try again.`
    if (!p.payerUserId) {
      // Paid from a booking link. Closing the payment page isn't news worth an email.
      if (!p.abandoned) await emailOrgContact(p.orgId, { title, body }, p.campaign?.id)
      return
    }
    await inboxOnly([p.payerUserId], p.orgId, {
      type: "payment_failed",
      title,
      body,
      href: p.documentNumber ? DOCUMENTS_HREF : p.campaign ? `/campaigns/${p.campaign.id}` : BILLING_HREF,
    })
  })
}

/** A5 (payer inbox) + O2 (ops push + email). */
export function notifyPaymentMismatch(p: {
  orgId: number
  payerUserId: string | null
  reference: string
}): Promise<void> {
  return safely("notifyPaymentMismatch", async () => {
    const notice = {
      title: "We're checking your payment",
      body: "Your payment needs a manual check. We'll update you within one working day.",
    }
    if (p.payerUserId) await inboxOnly([p.payerUserId], p.orgId, { type: "payment_review", href: BILLING_HREF, ...notice })
    // Safely on its own: a failed email must not keep the alert below from finance.
    else await safely("notifyPaymentMismatch:email", () => emailOrgContact(p.orgId, notice))
    await alertOpsFinance({
      title: `Payment amount mismatch: ${p.reference}`,
      body: `Paystack reported a different amount or currency for ${p.reference} (org #${p.orgId}). Nothing was credited.`,
      email: true,
    })
  })
}

const RELEASE_REASON = {
  rejected: "was not approved",
  cancelled: "was cancelled",
  completed: "finished under budget",
} as const

/** A6. */
export function notifyCreditReleased(p: {
  orgId: number
  amountKes: number
  campaign: CampaignRef
  reason: keyof typeof RELEASE_REASON
}): Promise<void> {
  return safely("notifyCreditReleased", async () => {
    const type = "credit_released"
    const body = `${p.campaign.name} ${RELEASE_REASON[p.reason]}. The money is yours to use or refund.`
    // The nightly job can run twice in one day; the same news twice reads like a second credit.
    if (p.reason === "completed") {
      const told = await prisma.customerNotification.findFirst({
        where: { org_id: p.orgId, type, body, created_at: { gte: new Date(Date.now() - 86_400_000) } },
        select: { id: true },
      })
      if (told) return
    }
    await noticeBillingReaders(p.orgId, { type, title: `${kes(p.amountKes)} back in your balance`, body }, p.campaign.id)
  })
}

/** A7: ops recorded a bank transfer. */
export function notifyManualTopUp(p: { orgId: number; amountKes: number }): Promise<void> {
  return safely("notifyManualTopUp", () =>
    noticeBillingReaders(p.orgId, {
      type: "payment_received",
      title: "Bank transfer received",
      body: `${kes(p.amountKes)} added to your balance.`,
    }),
  )
}

const REFUND_METHOD = { mpesa: "M-Pesa", card: "card", other: "original payment method" } as const

/** A8 (email + inbox + push) | A9 (inbox) | A10 (inbox + O4 ops alert, emailed). */
export function notifyRefundUpdate(p: {
  orgId: number
  amountKes: number
  method: keyof typeof REFUND_METHOD
  stage: "sent" | "processed" | "delayed"
  /** Who paid the refunded payment, for the A8 email; billing_email always gets it too. */
  payerUserId?: string | null
  /** The invoice it was paid on, as it stands now. None of that money is balance. */
  document?: DocumentStanding | null
}): Promise<void> {
  const { document } = p
  const amount = `${kes(p.amountKes)}${document ? ` for invoice ${document.number}` : ""}`
  const href = document ? DOCUMENTS_HREF : BILLING_HREF
  const standing = document && document.status !== "void" ? ` ${standingText(document)}` : ""
  return safely("notifyRefundUpdate", async () => {
    if (p.stage === "sent") {
      const title = "Refund on its way"
      const body = `${amount} is going back to your ${REFUND_METHOD[p.method]}. It can take up to 10 business days.${standing}`
      await noticeBillingReaders(p.orgId, { type: "refund_sent", title, body, href })
      const to = await receiptAddresses(p.orgId, p.payerUserId ?? null)
      if (to.length) await sendEmail(to, title, await renderTemplate(MoneyUpdate, { title, body }))
      return
    }

    const ids = await listOrgMemberIdsWithPermission(p.orgId, "billing:read")
    const body =
      p.stage === "processed"
        ? `${amount} has been returned.`
        : `We couldn't complete your ${kes(p.amountKes)} refund${document ? ` for invoice ${document.number}` : ""} yet. Our team will contact you.`
    if (!ids.length) {
      await safely("notifyRefundUpdate:email", () => emailOrgContact(p.orgId, { title: p.stage === "processed" ? "Refund completed" : "Refund delayed", body }))
    }
    if (p.stage === "processed") {
      await inboxOnly(ids, p.orgId, {
        type: "refund_processed",
        title: "Refund completed",
        body,
        href,
      })
      return
    }

    await inboxOnly(ids, p.orgId, {
      type: "refund_delayed",
      title: "Refund delayed",
      body,
      href,
    })
    const org = await prisma.advertiserOrg.findUnique({ where: { id: p.orgId }, select: { name: true, deleted_at: true } })
    await alertOpsFinance({
      title: `Refund needs attention: ${org ? orgDisplayName(org) : `org #${p.orgId}`}${document ? `, ${document.number}` : ""}`,
      body: `A ${kes(p.amountKes)} refund ${document ? `on invoice ${document.number} ` : ""}failed or needs attention in Paystack.${document ? ` ${standingText(document)}` : ""}`,
      email: true,
    })
  })
}

// ---------------------------------------------------------------------- ops

/** O2–O7 primitive: push to every ops device; email the admins when urgent. */
export function alertOpsFinance(p: { title: string; body: string; email?: boolean }): Promise<void> {
  return safely("alertOpsFinance", async () => {
    await notifyOpsStaffAlert({
      type: "finance",
      entityId: 0,
      submitterName: "Finance",
      title: p.title,
      body: p.body,
      href: OPS_FINANCES_HREF,
    })
    if (p.email) {
      await sendAdminEmail(p.title, await renderTemplate(MoneyUpdate, { title: p.title, body: p.body }), "finance")
    }
  })
}

// ------------------------------------------------------------------- driver

async function noticeDriver(clerkUserId: string, type: string, title: string, body: string) {
  await notifyDriver(clerkUserId, { type, title, body, href: DRIVER_EARNINGS_HREF })
}

/** D1, with an email | D2. */
export async function notifyPayoutUpdate(p: {
  driverClerkUserId: string
  amountKes: number
  method: "mpesa" | "bank"
  /** The transfer's reference. A payout that came back and was sent again has a new one. */
  reference: string
  /** First day of the month it pays for. */
  periodMonth: Date
  stage: "settled" | "failed"
}): Promise<void> {
  await safely("notifyPayoutUpdate", () =>
    p.stage === "settled"
      ? noticeDriver(
          p.driverClerkUserId,
          "payout_settled",
          "Payout sent",
          `${kes(p.amountKes)} sent to your ${p.method === "mpesa" ? "M-Pesa" : "bank account"}.`,
        )
      : noticeDriver(
          p.driverClerkUserId,
          "payout_failed",
          "Payout didn't go through",
          "We're looking into it and will resend.",
        ),
  )
  if (p.stage === "settled") await emailPayout(p)
}

/** Once per transfer, however often this is called; a failed one is tried again. The inbox row and phone alert are notifyPayoutUpdate's. */
export function emailPayout(p: { driverClerkUserId: string; amountKes: number; reference: string; periodMonth: Date }): Promise<void> {
  return safely("emailPayout", async () => {
    const amount = kes(p.amountKes)
    const period = p.periodMonth.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })
    await sendNotices([
      {
        kind: "driver_payout",
        subject: p.reference,
        audience: "driver",
        clerkUserId: p.driverClerkUserId,
        email: {
          build: async (to) => ({
            subject: `${amount} has been paid for ${period}`,
            html: await renderTemplate(DriverPayout, { name: to.firstName ?? "there", amount, period, reference: p.reference }),
          }),
        },
      },
    ])
  })
}

/** D3: account-takeover guard — a changed number redirects money. */
export function notifyPayoutDetailsChanged(driverClerkUserId: string): Promise<void> {
  return safely("notifyPayoutDetailsChanged", async () => {
    const title = "Your payout details changed"
    const body = "If this wasn't you, contact support now."
    await noticeDriver(driverClerkUserId, "payout_details_changed", title, body)
    const email = await getDriverEmail(driverClerkUserId)
    if (email) await sendEmail(email, title, await renderTemplate(MoneyUpdate, { title, body }))
  })
}
