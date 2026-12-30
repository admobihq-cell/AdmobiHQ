import { NextResponse } from "next/server"

import { auditFromDriverUser } from "@/lib/audit"
import { jsonError, requireDriverAccess } from "@/lib/api-utils"
import { getDriverEmail } from "@/lib/driver/driver-clerk"
import {
  missingProfileDocuments,
  missingProfileFields,
  toDriverProfileDto,
} from "@/lib/driver/driver-profile-dto"
import { EDITABLE_STATUSES, getOrCreateDriverProfile, whileProfileEditable } from "@/lib/driver/driver-profile-store"
import { renderTemplate } from "@/lib/email/render-template"
import { sendAdminEmail, sendEmail } from "@/lib/email/send-email"
import { AdminAlert, reviewUrl } from "@/lib/email/templates/AdminAlert"
import { DriverApplicationSubmitted } from "@/lib/email/templates/DriverApplicationSubmitted"
import { pausedResponse } from "@/lib/pauses"
import { prisma } from "@/lib/prisma"
import { publishDriverNotice } from "@/lib/driver/publish-driver-notice"
import { liveChannel, publishLive } from "@/lib/realtime"

export async function POST() {
  const auth = await requireDriverAccess()
  if (auth.error) return auth.error

  const profile = await getOrCreateDriverProfile(auth.access.userId)
  if (!EDITABLE_STATUSES.has(profile.status)) {
    return jsonError(`Profile can't be submitted while status is "${profile.status}"`, 409)
  }

  const missingFields = missingProfileFields(profile)
  const missingDocuments = missingProfileDocuments(profile.documents)
  if (missingFields.length > 0 || missingDocuments.length > 0) {
    return jsonError("Profile is incomplete", 400, { missingFields, missingDocuments })
  }

  const paused = await pausedResponse("driver_signups")
  if (paused) return paused

  // Checked again under the lock: a second tap must not resubmit (or undo a decision made in
  // between), and a document removed in another tab must not leave an incomplete application.
  const include = { documents: { orderBy: { created_at: "asc" } } } as const
  const updated = await whileProfileEditable(profile.id, async (tx) => {
    const current = await tx.driverProfile.findUniqueOrThrow({ where: { id: profile.id }, include })
    if (missingProfileFields(current).length > 0 || missingProfileDocuments(current.documents).length > 0) return null
    return tx.driverProfile.update({
      where: { id: profile.id },
      data: { status: "submitted", submitted_at: new Date(), rejection_reason: null },
      include,
    })
  })
  if (!updated) return jsonError("Your application changed while you were submitting it. Refresh and try again.", 409)

  await auditFromDriverUser(auth.access.userId, {
    action: "update",
    entity_type: "driver_profile",
    entity_id: updated.id,
    summary: `Driver profile #${updated.id} submitted for review`,
  })

  // Notify the driver + ops admins (fire-and-forget, never blocks the response)
  try {
    const name = updated.full_name ?? "there"

    await prisma.driverNotification.create({
      data: {
        clerk_user_id: auth.access.userId,
        type: "application_submitted",
        title: "Application submitted",
        body: "We're reviewing your documents — this usually takes a day or two.",
      },
    })
    await publishDriverNotice(auth.access.userId, "application_submitted", auth.access.userId)

    const driverEmail = await getDriverEmail(auth.access.userId)
    if (driverEmail) {
      const html = await renderTemplate(DriverApplicationSubmitted, { name })
      await sendEmail(driverEmail, "We got your Admobi driver application", html).catch((error) => console.error("[driver/profile/submit] Confirmation email failed:", error))
    }

    const adminHtml = await renderTemplate(AdminAlert, {
      type: "driver-application",
      submitterName: name,
      submitterEmail: driverEmail || "No email on file",
      submitterPhone: updated.phone || undefined,
      submitterCity: updated.city || undefined,
      additionalInfo: `Driver profile #${updated.id}`,
      reviewUrl: reviewUrl(`/driver-applications/${updated.id}`),
    })
    await sendAdminEmail(`Driver application ready for review: ${name}`, adminHtml, "driver_application")
  } catch (error) {
    console.error("[driver/profile/submit] Failed to send notifications:", error)
  }

  await publishLive([liveChannel.ops], { topic: "application", id: updated.id })
  return NextResponse.json(toDriverProfileDto(updated))
}
