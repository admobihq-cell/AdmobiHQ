import { Prisma, type Campaign } from "@prisma/client"

import {
  bookingStage,
  campaignFlightPhase,
  canWithdrawCampaign,
  formatKes,
  holdDeadline,
  nairobiDay,
  toDayIso,
  type bookingCreateSchema,
  type bookingUpdateSchema,
  type BookingCustomerMatch,
  type BookingPaymentInput,
  type OpsBookingDto,
  type PublicBookingDto,
} from "@workspace/ops-contracts"
import type { z } from "zod"

import { AccountRestrictedError, assertOrgMayAct } from "@/lib/access/restrictions"
import { findClerkUserIdByEmail } from "@/lib/advertiser/advertiser-org"
import { revokeClaimLinks } from "@/lib/bookings/booking-claim"
import { mintBookingLink, revokeBookingLinks, type Booking } from "@/lib/bookings/booking-links"
import { MAX_CREATIVES_PER_CAMPAIGN } from "@/lib/campaigns/campaign-creative-storage"
import {
  artworkNeeded,
  attachedVideoTooLong,
  CAMPAIGN_STOPPED,
  closeOpenChanges,
  CREATIVES_INCLUDE,
  EDITABLE_STATUSES,
  isReadyToSubmit,
  LINK_VIDEO_ADVICE,
} from "@/lib/campaigns/campaign-store"
import { isReviewersReason, markAwaitingArtwork, markCampaignSubmitted, type SubmittedCampaign } from "@/lib/campaigns/submit-campaign"
import { availableKes, dueNowKes, flightEnded, lockOrg, unspentBudgetKes } from "@/lib/payments/funding"
import { fundAndBook } from "@/lib/payments/settle-payment"
import { prisma } from "@/lib/prisma"
import { bookSlots, lockCampaign, refusalMessage, type SlotRefusal } from "@/lib/slots/slot-store"

type Tx = Prisma.TransactionClient
const TX = { maxWait: 10_000, timeout: 20_000 }

/** Shown to ops next to a file, and what lets a link remove only its own uploads. */
export const LINK_UPLOADER = "Customer, by link"

/** A refusal the caller turns into a response. Thrown inside a transaction so nothing is half saved. */
export class BookingError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 402 | 404 | 409 = 409,
    readonly issues?: unknown,
    /** Said instead to someone on a booking link, when `message` is only for ops. */
    readonly forLink?: string,
  ) {
    super(message)
  }
}
const spaceError = (r: SlotRefusal) => new BookingError(refusalMessage(r), r.reason === "no_space" ? 409 : 400, { slots: r })

/** What a booking or feedback link says while its organization is suspended. */
export const LINK_CLOSED = "We can't send this in right now. Please contact Admobi."

/** In our own words: the message on a suspension is written to the organization, and ops reads this one.
 * A link may be held by anyone, so it isn't told about the suspension. */
async function assertMayBook(tx: Tx, orgId: number) {
  try {
    await assertOrgMayAct(orgId, tx)
  } catch (error) {
    if (error instanceof AccountRestrictedError) {
      throw new BookingError("This organization is suspended, so nothing can be booked or sent to review for it.", 409, undefined, LINK_CLOSED)
    }
    throw error
  }
}

const dayDate = (day: string) => new Date(`${day}T00:00:00Z`)

function assertFutureFlight(startsOn: string) {
  if (startsOn < nairobiDay(new Date())) throw new BookingError("The start date has passed. Pick a new one.", 400)
}

// ------------------------------------------------------------------ customers

/** Organizations that may already be this customer. An exact match is the same email. */
export async function findCustomers(q: { email?: string | null; phone?: string | null; text?: string | null }): Promise<BookingCustomerMatch[]> {
  const email = q.email?.trim().toLowerCase() || null
  const phone = q.phone?.replace(/\D/g, "").slice(-9) || null
  const text = q.text?.trim() || null
  const found = new Map<number, BookingCustomerMatch>()
  const add = (org: { id: number; name: string; billing_email: string | null }, reason: string, exact: boolean) => {
    if (!found.has(org.id)) found.set(org.id, { orgId: org.id, name: org.name, email: org.billing_email, reason, exact })
  }
  const select = { id: true, name: true, billing_email: true } as const
  const live = { deleted_at: null }

  if (email) {
    const clerkId = await findClerkUserIdByEmail(email)
    const member = clerkId
      ? await prisma.advertiserMember.findFirst({ where: { clerk_user_id: clerkId, removed_at: null, org: live }, select: { org: { select } } })
      : null
    if (member) add(member.org, "Has an account with this email", true)
    const same = { equals: email, mode: "insensitive" as const }
    for (const org of await prisma.advertiserOrg.findMany({
      where: { ...live, OR: [{ billing_email: same }, { campaigns: { some: { contact_email: same } } }] },
      select,
      take: 10,
    })) add(org, "Same email", true)
  }
  // Numbers are typed every way there is (0712…, +254 712…), so compare their last nine digits.
  if (phone && phone.length === 9) {
    const rows = await prisma.$queryRaw<{ id: number; name: string; billing_email: string | null }[]>`
      SELECT DISTINCT o.id, o.name, o.billing_email FROM advertiser_orgs o JOIN campaigns c ON c.org_id = o.id
      WHERE o.deleted_at IS NULL AND right(regexp_replace(c.contact_phone, '\\D', '', 'g'), 9) = ${phone} LIMIT 10`
    for (const org of rows) add(org, "Same phone number", false)
  }
  if (text && text.length >= 2) {
    for (const org of await prisma.advertiserOrg.findMany({
      where: { ...live, OR: [{ name: { contains: text, mode: "insensitive" } }, { billing_email: { contains: text, mode: "insensitive" } }] },
      select,
      orderBy: { name: "asc" },
      take: 10,
    })) add(org, "Similar name", false)
  }
  return [...found.values()]
}

// -------------------------------------------------------------------- booking

type CreateInput = z.output<typeof bookingCreateSchema>
type OpsActor = { userId: string; email: string }

export async function createBooking(actor: OpsActor, input: CreateInput): Promise<{ campaign: Campaign; company: string; url: string }> {
  const { brief } = input
  assertFutureFlight(brief.starts_on)
  if (!input.confirmed) {
    const matches = input.orgId ? [] : (await findCustomers({ email: input.email })).filter((m) => m.exact)
    if (matches.length) throw new BookingError("This customer may already be in Admobi", 409, { matches })
    const contact = [
      ...(input.email ? [{ contact_email: { equals: input.email, mode: "insensitive" as const } }] : []),
      ...(input.orgId ? [{ org_id: input.orgId }] : []),
    ]
    const twin = contact.length
      ? await prisma.campaign.findFirst({
          where: {
            booked_by_ops_id: { not: null },
            status: { notIn: ["cancelled", "rejected"] },
            starts_on: { lte: dayDate(brief.ends_on) },
            ends_on: { gte: dayDate(brief.starts_on) },
            OR: contact,
          },
          select: { id: true, name: true },
        })
      : null
    if (twin) throw new BookingError(`They already have a booking on these dates: ${twin.name}`, 409, { duplicate: twin })
  }

  return prisma.$transaction(async (tx) => {
    // A suspension or a deletion takes this lock too, so neither can land between the check and the booking.
    if (input.orgId) await lockOrg(tx, input.orgId)
    const org = input.orgId
      ? await tx.advertiserOrg.findFirst({ where: { id: input.orgId, deleted_at: null } })
      : await tx.advertiserOrg.create({ data: { name: input.company, billing_email: input.email } })
    if (!org) throw new BookingError("That organization no longer exists", 404)
    await assertMayBook(tx, org.id)
    const lead = input.leadId ? await tx.lead.findFirst({ where: { id: input.leadId, deleted_at: null }, select: { id: true } }) : null
    const { starts_on, ends_on, ...fields } = brief
    const created = await tx.campaign.create({
      data: {
        ...fields,
        org_id: org.id,
        starts_on: dayDate(starts_on),
        ends_on: dayDate(ends_on),
        contact_name: input.contactName,
        contact_email: input.email,
        contact_phone: input.phone,
        booked_by_ops_id: actor.userId,
        booked_by_ops_email: actor.email,
        lead_id: lead?.id ?? null,
        ops_hold_until: holdDeadline(input.holdDays, starts_on),
      },
    })
    const refusal = await bookSlots(tx, created)
    if (refusal) throw spaceError(refusal)
    const url = await mintBookingLink(created.id, tx)
    return { campaign: await tx.campaign.findUniqueOrThrow({ where: { id: created.id } }), company: org.name, url }
  }, TX)
}

/** Edits the booking and re-checks its space together: if the new version doesn't fit, nothing changes. */
export async function updateBooking(
  id: number,
  input: z.output<typeof bookingUpdateSchema>,
): Promise<{ campaign: Campaign; emailChanged: boolean }> {
  return prisma.$transaction(async (tx) => {
    const { org_id } = await opsBookingRef(tx, id)
    await lockOrg(tx, org_id)
    const current = await lockCampaign(tx, id)
    const { brief, contact, holdDays } = input
    if (brief || holdDays) await assertMayBook(tx, org_id)
    if ((brief || holdDays) && !(current.status === "draft" || (current.status === "changes_requested" && current.funded_at))) {
      throw new BookingError("This booking can't be changed now. Ask for changes in review first.")
    }
    if (current.funded_at && brief?.budget_kes != null && brief.budget_kes !== Number(current.budget_kes)) {
      throw new BookingError("It's already paid for, so the budget can't change. Cancel it and make a new booking.")
    }
    if (current.funded_at && holdDays) throw new BookingError("It's paid for, so its space is already kept.")
    if (brief?.starts_on) assertFutureFlight(brief.starts_on)

    const { starts_on, ends_on, ...fields } = brief ?? {}
    const startsOn = starts_on ?? toDayIso(current.starts_on!)
    const endsOn = ends_on ?? toDayIso(current.ends_on!)
    if (endsOn < startsOn) throw new BookingError("The flight can't end before it starts", 400)
    const held = current.ops_hold_until && current.ops_hold_until > new Date() ? current.ops_hold_until : null
    // A flight moved earlier can't be held past its first day.
    const latest = holdDeadline(7, startsOn)
    const deadline = current.funded_at ? undefined : holdDays ? holdDeadline(holdDays, startsOn) : held && held > latest ? latest : (held ?? undefined)

    const emailChanged = !!contact && (contact.email ?? null) !== (current.contact_email?.toLowerCase() ?? null)
    const updated = await tx.campaign.update({
      where: { id },
      data: {
        ...fields,
        ...(brief ? { starts_on: dayDate(startsOn), ends_on: dayDate(endsOn), artwork_reminded_at: null } : {}),
        ...(contact ? { contact_name: contact.contactName, contact_email: contact.email, contact_phone: contact.phone } : {}),
        ...(deadline ? { ops_hold_until: deadline } : {}),
        ...(holdDays ? { hold_reminded_at: null, hold_lapsed_at: null } : {}),
      },
    })
    if ((brief || holdDays) && (deadline || current.funded_at)) {
      const refusal = await bookSlots(tx, updated, { share: !!current.funded_at })
      if (refusal) throw spaceError(refusal)
    }
    if (emailChanged) {
      // Whoever the old address belongs to must not pay, upload or claim any more.
      await revokeBookingLinks(id, tx)
      await revokeClaimLinks(tx, org_id)
      const members = await tx.advertiserMember.count({ where: { org_id, removed_at: null } })
      if (members === 0) await tx.advertiserOrg.update({ where: { id: org_id }, data: { billing_email: contact!.email } })
    }
    return { campaign: await tx.campaign.findUniqueOrThrow({ where: { id } }), emailChanged }
  }, TX)
}

async function opsBookingRef(tx: Tx, id: number): Promise<{ org_id: number }> {
  const row = await tx.campaign.findUnique({ where: { id }, select: { org_id: true, booked_by_ops_id: true } })
  if (!row?.booked_by_ops_id || row.org_id == null) throw new BookingError("Not found", 404)
  return { org_id: row.org_id }
}

export const canCancelBooking = (c: Pick<Campaign, "status" | "starts_on">) =>
  c.status === "draft" ||
  canWithdrawCampaign({ status: c.status, starts_on: c.starts_on && toDayIso(c.starts_on) }, nairobiDay(new Date()))

/** Frees the space and stops the links. Money already paid becomes the customer's credit. */
export async function cancelBooking(id: number): Promise<{ campaign: Campaign; releasedKes: number; closedChanges: number }> {
  return prisma.$transaction(async (tx) => {
    const { org_id } = await opsBookingRef(tx, id)
    await lockOrg(tx, org_id)
    const current = await lockCampaign(tx, id)
    if (!canCancelBooking(current)) throw new BookingError("This booking can't be cancelled now")
    const releasedKes = current.funded_at ? await unspentBudgetKes(id, Number(current.budget_kes ?? 0), tx) : 0
    const campaign = await tx.campaign.update({
      where: { id },
      data: { status: "cancelled", funded_at: null, ops_hold_until: null, slots_held_until: null },
    })
    await revokeBookingLinks(id, tx)
    const closedChanges = await closeOpenChanges(tx, { campaign_id: id }, CAMPAIGN_STOPPED)
    return { campaign, releasedKes, closedChanges }
  }, TX)
}

// ---------------------------------------------------------------------- money

type Funded = { submitted: SubmittedCampaign | null; awaitingArtwork: boolean }

/** Pays for the booking from the customer's balance. Null when the balance doesn't cover it. */
async function fundFromBalance(tx: Tx, campaign: Campaign): Promise<Funded | null> {
  if (campaign.org_id != null) await assertMayBook(tx, campaign.org_id)
  if (flightEnded(campaign)) throw new BookingError("The campaign's dates have passed. Pick new dates first.", 400)
  const result = await fundAndBook(tx, campaign, { artworkLater: true })
  if (result.ok) {
    if (result.awaitingArtwork) {
      await markAwaitingArtwork(tx, campaign.id)
      return { submitted: null, awaitingArtwork: true }
    }
    return { submitted: await markCampaignSubmitted(tx, campaign.id), awaitingArtwork: false }
  }
  if ("maxBudgetKes" in result) throw spaceError(result)
  if (result.reason === "unfunded") return null
  throw new BookingError("The booking changed. Refresh and try again.")
}

export async function dueKes(tx: Tx, campaign: Pick<Campaign, "id" | "org_id" | "budget_kes" | "funded_at">): Promise<number> {
  if (campaign.funded_at || campaign.org_id == null) return 0
  return dueNowKes(await unspentBudgetKes(campaign.id, Number(campaign.budget_kes ?? 0), tx), await availableKes(tx, campaign.org_id))
}

/**
 * What a booking link asks for. In an organization people already use, credit left from other campaigns
 * is theirs to spend from the app, so the link neither spends it nor hints at it: it asks for the whole
 * budget, less what was paid for this booking.
 */
export async function linkDueKes(tx: Tx, c: Booking): Promise<number> {
  const due = await dueKes(tx, c)
  if (c.funded_at || !c.org?._count.members) return due
  const paid = await tx.walletTransaction.aggregate({ where: { campaign_id: c.id, kind: "top_up" }, _sum: { amount_kes: true } })
  return Math.max(due, Number(c.budget_kes ?? 0) - Number(paid._sum.amount_kes ?? 0), 0)
}

export type RecordedPayment = Funded & { dueKes: number; spaceProblem: string | null }

/**
 * A bank, M-Pesa or cash payment finance has seen arrive: the credit, the funding and the space in one
 * transaction. If the space is gone or the money is short, the money is still recorded and says so.
 */
export async function recordBookingPayment(actor: OpsActor, id: number, input: BookingPaymentInput): Promise<RecordedPayment> {
  const amount = Math.round(input.amountKes * 100) / 100
  try {
    return await prisma.$transaction(async (tx) => {
      const { org_id } = await opsBookingRef(tx, id)
      await lockOrg(tx, org_id)
      const current = await lockCampaign(tx, id)
      if (current.funded_at) throw new BookingError("This booking is already paid for")
      if (!EDITABLE_STATUSES.has(current.status)) throw new BookingError(`This booking is ${current.status}, so it can't take a payment`)
      await tx.walletTransaction.create({
        data: {
          org_id,
          campaign_id: id,
          kind: "top_up",
          amount_kes: amount,
          provider: "manual",
          reference: input.reference,
          description: `Payment for campaign #${id} (${input.method})`,
          occurred_at: new Date(),
          created_by: actor.userId,
        },
      })
      try {
        const funded = await fundFromBalance(tx, current)
        if (funded) return { ...funded, dueKes: 0, spaceProblem: null }
        return { submitted: null, awaitingArtwork: false, dueKes: await dueKes(tx, current), spaceProblem: null }
      } catch (error) {
        // These refusals are decided before anything is written, so the credit alone is kept.
        if (!(error instanceof BookingError)) throw error
        return { submitted: null, awaitingArtwork: false, dueKes: 0, spaceProblem: error.message }
      }
    }, TX)
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new BookingError("That reference is already recorded")
    }
    throw error
  }
}

/** Sends a booking to review, paying from the balance first if it isn't paid for yet. */
export async function submitBooking(id: number): Promise<Funded> {
  return prisma.$transaction(async (tx) => {
    const { org_id } = await opsBookingRef(tx, id)
    await lockOrg(tx, org_id)
    const current = await lockCampaign(tx, id)
    if (!EDITABLE_STATUSES.has(current.status)) throw new BookingError(`This booking is already ${current.status === "submitted" ? "in review" : current.status}`)
    if (!current.funded_at) {
      const funded = await fundFromBalance(tx, current)
      if (!funded) throw new BookingError(`${formatKes(await dueKes(tx, current))} still to pay`, 402)
      return funded
    }
    await assertMayBook(tx, org_id)
    if (!(await isReadyToSubmit(tx, current))) {
      const withArtwork = await tx.campaign.findUniqueOrThrow({ where: { id }, include: CREATIVES_INCLUDE })
      const tooLong = attachedVideoTooLong(withArtwork)
      if (tooLong) throw new BookingError(tooLong, 400, undefined, attachedVideoTooLong(withArtwork, LINK_VIDEO_ADVICE)!)
      throw new BookingError("Some artwork is still missing", 400)
    }
    if (flightEnded(current)) throw new BookingError("The campaign's dates have passed. Pick new dates first.", 400)
    const refusal = await bookSlots(tx, current, { share: true })
    if (refusal) throw spaceError(refusal)
    return { submitted: await markCampaignSubmitted(tx, id), awaitingArtwork: false }
  }, TX)
}

// ---------------------------------------------------------------------- views

async function summary(c: Booking, due: typeof linkDueKes) {
  const missingArtwork = artworkNeeded(c)
  const holdUntil = c.ops_hold_until?.toISOString() ?? null
  return {
    stage: bookingStage({ status: c.status, holdUntil, missingArtwork: missingArtwork.length > 0, reviewerAsked: isReviewersReason(c.review_reason) }),
    company: c.org?.name ?? "",
    campaignName: c.name,
    market: c.market,
    format: c.format,
    startsOn: c.starts_on ? toDayIso(c.starts_on) : null,
    endsOn: c.ends_on ? toDayIso(c.ends_on) : null,
    budgetKes: Number(c.budget_kes ?? 0),
    dueKes: c.status === "cancelled" || c.funded_at ? 0 : await prisma.$transaction((tx) => due(tx, c)),
    holdUntil: c.funded_at ? null : holdUntil,
    missingArtwork,
    reviewReason: c.status === "draft" ? null : c.review_reason,
    files: c.creatives.map((x) => ({
      id: x.id,
      name: x.media_asset.original_filename ?? x.media_asset.name,
      addedBy: x.media_asset.uploaded_by_label,
      removable: x.media_asset.uploaded_by_label === LINK_UPLOADER,
    })),
  }
}

/** A link may pay for a draft only: a rejected or cancelled booking needs a person to look at it. */
export const linkCanPay = (c: Pick<Campaign, "status" | "funded_at" | "ends_on">) => c.status === "draft" && !c.funded_at && !flightEnded(c)
export const linkCanEdit = (c: Pick<Campaign, "status">) => c.status === "draft" || c.status === "changes_requested"

/** Unpaid, it would be paid from the balance: only where that balance is this customer's own booking money. */
export const linkCanSubmit = (c: Booking) => linkCanEdit(c) && (c.funded_at != null || c.org?._count.members === 0)

export async function toPublicBooking(c: Booking): Promise<PublicBookingDto> {
  const base = await summary(c, linkDueKes)
  const editable = linkCanEdit(c)
  return {
    ...base,
    // Who else touched it is ops's business.
    files: base.files.map((f) => ({ ...f, addedBy: null, removable: f.removable && editable })),
    flightPhase: campaignFlightPhase(c.status, c.starts_on, c.ends_on),
    canPay: linkCanPay(c) && base.dueKes > 0,
    needsEmail: !c.contact_email && !c.org?.billing_email,
    canUpload: editable && c.creatives.length < MAX_CREATIVES_PER_CAMPAIGN,
    canSubmit: linkCanSubmit(c) && base.missingArtwork.length === 0 && base.dueKes === 0,
    canClaim: c.org?._count.members === 0 && !!c.contact_email,
  }
}

export async function toOpsBooking(c: Booking): Promise<OpsBookingDto> {
  return {
    ...(await summary(c, dueKes)),
    id: c.id,
    orgId: c.org_id,
    noAccount: c.org?._count.members === 0,
    contactName: c.contact_name,
    email: c.contact_email,
    phone: c.contact_phone,
    bookedBy: c.booked_by_ops_email,
    leadId: c.lead_id,
    funded: c.funded_at != null,
    canCancel: canCancelBooking(c),
  }
}
