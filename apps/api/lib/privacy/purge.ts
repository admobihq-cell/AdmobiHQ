import { FORMER_LABEL, nairobiDay, RETENTION } from "@workspace/ops-contracts"

import { retireOrgRows } from "@/lib/advertiser/advertiser-org"
import { lockOrg } from "@/lib/payments/funding"
import { erasePersonRows } from "@/lib/privacy/person-rows"
import { prisma } from "@/lib/prisma"
import { destroyPrivateAssetConfirmed, type PrivateResourceType } from "@/lib/storage/private-media"

/*
 * Deletion that the privacy policy promises, shared by the self-serve account
 * deletion route and the retention cron. Financial records (payouts, payments,
 * invoices, wallet rows) are never touched here: Kenyan tax law requires them
 * for 5 years.
 */

/**
 * Deletes document files, then the rows of only those files Cloudinary confirmed
 * gone: a row without a file is harmless, a file without a row is personal data
 * nobody can find to delete. Returns how many failed, so callers can retry.
 */
export async function purgeDriverDocuments(profileIds: number[]): Promise<{ deleted: number; failed: number }> {
  if (profileIds.length === 0) return { deleted: 0, failed: 0 }
  const documents = await prisma.driverDocument.findMany({
    where: { profile_id: { in: profileIds } },
    select: { id: true, cloudinary_public_id: true },
  })
  const gone: number[] = []
  for (const doc of documents) {
    if (await destroyPrivateAssetConfirmed(doc.cloudinary_public_id, "image")) gone.push(doc.id)
  }
  if (gone.length > 0) await prisma.driverDocument.deleteMany({ where: { id: { in: gone } } })
  return { deleted: gone.length, failed: documents.length - gone.length }
}

const UNPAID_PAYOUT_STATUSES = new Set(["pending", "processing", "failed", "reversed"])

export type DriverDeletionResult =
  | { ok: true }
  | { ok: false; reason: "payout_in_flight" | "storage_unavailable" }

/**
 * Removes a driver's personal data before their Clerk user is deleted.
 *
 * A profile with payout history is kept as a stub — name and KRA PIN only — so
 * the payouts stay valid tax records; everything else on it is cleared. A
 * profile with no payouts is deleted outright. Safety incidents stay (they may
 * be needed for insurance or legal claims) and are scrubbed by the retention
 * cron on schedule.
 */
export async function deleteDriverPersonalData(clerkUserId: string): Promise<DriverDeletionResult> {
  const profile = await prisma.driverProfile.findUnique({
    where: { clerk_user_id: clerkUserId },
    include: { payouts: { select: { status: true } } },
  })

  // Failed or reversed payouts are money still owed: deleting would wipe the
  // payout details ops needs to pay it.
  if (profile?.payouts.some((p) => UNPAID_PAYOUT_STATUSES.has(p.status))) {
    return { ok: false, reason: "payout_in_flight" }
  }

  // Stop before touching the database if any file survived, so the driver can
  // retry and the rows still point at what's left.
  if (profile && (await purgeDriverDocuments([profile.id])).failed > 0) {
    return { ok: false, reason: "storage_unavailable" }
  }

  await prisma.$transaction([
    ...(profile
      ? profile.payouts.length > 0
        ? [
            prisma.driverProfile.update({
              where: { id: profile.id },
              data: {
                // Kept for the payout tax records: full_name, kra_pin.
                // The unique clerk_user_id is freed so the stub can't be signed back into.
                clerk_user_id: `deleted:${profile.id}`,
                phone: null,
                city: null,
                national_id_number: null,
                payout_method: null,
                payout_mpesa_msisdn: null,
                payout_bank_name: null,
                payout_bank_account: null,
                payout_bank_code: null,
                paystack_recipient_code: null,
                rejection_reason: null,
                status: "deleted",
              },
            }),
          ]
        : [prisma.driverProfile.delete({ where: { id: profile.id } })]
      : []),
    prisma.driverNotification.deleteMany({ where: { clerk_user_id: clerkUserId } }),
    prisma.driverPushToken.deleteMany({ where: { clerk_user_id: clerkUserId } }),
    ...erasePersonRows("driver", clerkUserId),
    prisma.announcementDelivery.deleteMany({ where: { clerk_user_id: clerkUserId } }),
    // Support messages cascade with their case.
    prisma.supportCase.deleteMany({ where: { driver_clerk_user_id: clerkUserId } }),
    // Kept incidents read "Jane Doe (former driver)" in ops from now on.
    // Same wording as formerName() in @workspace/ops-contracts.
    prisma.$executeRaw`UPDATE safety_incidents
      SET driver_name = COALESCE(NULLIF(trim(driver_name), '') || ' (former driver)', ${FORMER_LABEL.driver})
      WHERE driver_clerk_user_id = ${clerkUserId}
        -- A retry after a Clerk failure must not stack a second suffix.
        AND (driver_name IS NULL OR (driver_name <> ${FORMER_LABEL.driver} AND driver_name NOT LIKE '% (former driver)'))`,
  ])

  return { ok: true }
}

function monthsAgo(months: number, now: Date): Date {
  const d = new Date(now)
  d.setMonth(d.getMonth() - months)
  return d
}

/** Someone who phoned and has no account. Deleting an account renames everyone else, and never reaches them. */
const NAMED_CALLER = { driver_clerk_user_id: null, driver_name: { not: null } }

export type RetentionReport = {
  enforced: boolean
  abandonedApplications: { profiles: number; documents: number }
  closedIncidents: { incidents: number; photos: number }
  unpaidBookings: { organizations: number }
  endedBlocks: { blocks: number }
  liftedBans: { bans: number }
  accountlessMessages: { messages: number }
}

/** Organizations ops made for a caller who never paid or signed up, with nothing done to them for 90 days. */
export function staleBookingOrgs(now: Date) {
  const before = new Date(now.getTime() - RETENTION.unpaidBookingDays * 86_400_000)
  return prisma.advertiserOrg.findMany({
    where: {
      deleted_at: null,
      members: { none: {} },
      campaigns: {
        some: { booked_by_ops_id: { not: null } },
        every: { booked_by_ops_id: { not: null }, status: { in: ["draft", "cancelled"] }, funded_at: null, updated_at: { lt: before } },
      },
      // Any money, or a quote or invoice, makes it a record to keep.
      walletTransactions: { none: {} },
      invoices: { none: {} },
      billingDocuments: { none: {} },
      supportCases: { none: {} },
      payments: { none: { status: { notIn: ["failed", "abandoned"] } } },
    },
    select: { id: true, mediaAssets: { select: { id: true, cloudinary_public_id: true, resource_type: true } } },
  })
}

/** Removes who they were and their artwork. The rows stay, empty, because old payment attempts point at them. */
export async function purgeBookingOrg(org: Awaited<ReturnType<typeof staleBookingOrgs>>[number]): Promise<void> {
  const gone: number[] = []
  for (const asset of org.mediaAssets) {
    if (await destroyPrivateAssetConfirmed(asset.cloudinary_public_id, asset.resource_type as PrivateResourceType)) gone.push(asset.id)
  }
  await prisma.$transaction(
    async (tx) => {
      // Before the campaigns, as payments do. `retireOrgRows` would take it after them.
      await lockOrg(tx, org.id)
      await tx.campaignCreative.deleteMany({ where: { media_asset_id: { in: gone } } })
      await tx.mediaAsset.deleteMany({ where: { id: { in: gone } } })
      // A file that survived is found again next week, so the rest waits for it.
      if (gone.length < org.mediaAssets.length) return
      await tx.bookingLink.deleteMany({ where: { campaign: { org_id: org.id } } })
      await tx.campaign.updateMany({
        where: { org_id: org.id },
        data: { status: "cancelled", ops_hold_until: null, contact_name: null, contact_email: null, contact_phone: null, notes: null },
      })
      await retireOrgRows(tx, org.id)
    },
    { maxWait: 10_000, timeout: 20_000 },
  )
}

/**
 * The scheduled half of the retention schedule in @workspace/ops-contracts
 * RETENTION. With `enforce: false` it only counts what it would delete.
 */
export async function runPrivacyRetention({ enforce, now = new Date() }: { enforce: boolean; now?: Date }): Promise<RetentionReport> {
  // 1. Driver applications never finished, or rejected, and untouched for a year.
  const staleProfiles = await prisma.driverProfile.findMany({
    where: {
      status: { in: ["draft", "changes_requested", "rejected"] },
      updated_at: { lt: monthsAgo(RETENTION.abandonedDriverApplicationMonths, now) },
      // Uploading a document doesn't touch the profile row, so a recent one counts as activity too.
      documents: { some: {}, none: { created_at: { gte: monthsAgo(RETENTION.abandonedDriverApplicationMonths, now) } } },
    },
    select: { id: true, _count: { select: { documents: true } } },
  })

  // 2. Safety incidents closed long enough ago: photos, location and contact snapshot go.
  const closedBefore = monthsAgo(RETENTION.closedSafetyIncidentMonths, now)
  const oldIncidents = await prisma.safetyIncident.findMany({
    where: {
      status: { in: ["resolved", "cancelled"] },
      updated_at: { lt: closedBefore },
      OR: [
        { photos: { some: {} } },
        { reported_lat: { not: null } },
        { last_lat: { not: null } },
        { driver_phone: { not: null } },
        { reported_place: { not: null } },
        NAMED_CALLER,
      ],
    },
    select: { id: true, photos: { select: { id: true, cloudinary_public_id: true } } },
  })

  // 3. Bookings ops made for someone who never paid.
  const staleOrgs = await staleBookingOrgs(now)

  // 4. Bans, suspensions and holds that outlived a deleted account and are over. Deleting the account took the name
  // off their activity line, which is how we know. Only the exact line person-rows.ts leaves counts: people choose
  // their own names, and one could be "Jane (deleted account)".
  const endedBlocks = (
    await prisma.$queryRaw<{ id: number }[]>`
      SELECT r.id FROM account_restrictions r
      WHERE r.subject_type IN ('customer', 'driver') AND (r.lifted_at IS NOT NULL OR r.ends_at <= ${now})
        AND EXISTS (
          SELECT 1 FROM audit_events e
          WHERE e.entity_type = 'account_restriction' AND e.entity_id = r.id::text
            AND e.summary ~ '^[^:]*: (advertiser|driver) \\(deleted account\\)( until \\d{4}-\\d{2}-\\d{2})?$'
        )`
  ).map((row) => row.id)

  // 5. The email and phone hashes are there to spot a banned person coming back. Lifting a ban clears them; this is
  // for the ones lifted before it did.
  const liftedBans = { lifted_at: { not: null }, OR: [{ email_hash: { not: null } }, { phone_hash: { not: null } }] }

  // 6. Messages to a booking contact without an account hold a hash of the address, so nothing goes twice. It is
  // needed until the campaign ends: one approved again on a later day is due its "live" message again.
  const addressBefore = new Date(now.getTime() - RETENTION.messageAddressDays * 86_400_000)
  const accountlessMessages = (
    await prisma.$queryRaw<{ id: number }[]>`
      SELECT s.id FROM notification_sends s
      WHERE s.clerk_user_id IS NULL AND s.dedupe_key LIKE '%:email-%' AND s.claimed_at < ${addressBefore}
        AND NOT EXISTS (SELECT 1 FROM campaigns c WHERE c.id = s.campaign_id AND c.ends_on >= ${nairobiDay(now)}::date)`
  ).map((row) => row.id)

  const report: RetentionReport = {
    enforced: enforce,
    abandonedApplications: {
      profiles: staleProfiles.length,
      documents: staleProfiles.reduce((n, p) => n + p._count.documents, 0),
    },
    closedIncidents: {
      incidents: oldIncidents.length,
      photos: oldIncidents.reduce((n, i) => n + i.photos.length, 0),
    },
    unpaidBookings: { organizations: staleOrgs.length },
    endedBlocks: { blocks: endedBlocks.length },
    liftedBans: { bans: await prisma.accountRestriction.count({ where: liftedBans }) },
    accountlessMessages: { messages: accountlessMessages.length },
  }
  if (!enforce) return report

  // Files that fail stay with their rows and are retried next week.
  await purgeDriverDocuments(staleProfiles.map((p) => p.id))

  const gonePhotoIds: number[] = []
  for (const incident of oldIncidents) {
    for (const photo of incident.photos) {
      if (await destroyPrivateAssetConfirmed(photo.cloudinary_public_id, "image")) gonePhotoIds.push(photo.id)
    }
  }
  // Updating an incident resets the date it is found by, so one with a photo left is not touched:
  // it is found again next week instead of in another year.
  const incidentIds = oldIncidents.filter((i) => i.photos.every((p) => gonePhotoIds.includes(p.id))).map((i) => i.id)
  await prisma.$transaction([
    prisma.safetyIncidentPhoto.deleteMany({ where: { id: { in: gonePhotoIds } } }),
    prisma.safetyIncident.updateMany({
      where: { id: { in: incidentIds } },
      data: {
        reported_lat: null,
        reported_lng: null,
        reported_accuracy_m: null,
        last_lat: null,
        last_lng: null,
        last_location_at: null,
        driver_phone: null,
        reported_place: null,
      },
    }),
    prisma.safetyIncident.updateMany({ where: { id: { in: incidentIds }, ...NAMED_CALLER }, data: { driver_name: null } }),
    prisma.accountRestriction.deleteMany({ where: { id: { in: endedBlocks } } }),
    prisma.accountRestriction.updateMany({ where: liftedBans, data: { email_hash: null, phone_hash: null } }),
    // The start of the key stays: the daily job reads it to see which campaigns had their message.
    prisma.$executeRaw`UPDATE notification_sends
      SET dedupe_key = regexp_replace(dedupe_key, ':email-[0-9a-f]{64}:', ':deleted-' || id || ':'), error = NULL
      WHERE id = ANY(${accountlessMessages})`,
  ])

  for (const org of staleOrgs) await purgeBookingOrg(org)

  return report
}
