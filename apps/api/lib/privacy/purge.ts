import { FORMER_LABEL, RETENTION } from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"
import { destroyPrivateAssetConfirmed } from "@/lib/storage/private-media"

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
    // What happened stays in the activity log; who they were does not.
    prisma.auditEvent.updateMany({
      where: { actor_type: "driver_user", actor_user_id: clerkUserId },
      data: { actor_email: null },
    }),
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

export type RetentionReport = {
  enforced: boolean
  abandonedApplications: { profiles: number; documents: number }
  closedIncidents: { incidents: number; photos: number }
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

  // 2. Safety incidents closed long enough ago: photos, GPS and contact snapshot go.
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
      ],
    },
    select: { id: true, photos: { select: { id: true, cloudinary_public_id: true } } },
  })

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
      },
    }),
  ])

  return report
}
