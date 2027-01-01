import { DRIVER_EXPORT_SECTIONS, parseExportSections } from "@workspace/ops-contracts"

import { recordAuditEvent } from "@/lib/audit"
import { requireDriverAccess } from "@/lib/api-utils"
import { driverClerkClient } from "@/lib/driver/driver-clerk"
import { buildDriverSection } from "@/lib/privacy/data-export"
import { notifyPrivacyActivity } from "@/lib/privacy/notify"
import { requireRecentVerification } from "@/lib/privacy/recent-verification"
import { personalDataExportResponse } from "@/lib/privacy/render-export"
import { checkRateLimit } from "@/lib/rate-limit"

export const maxDuration = 60
export const dynamic = "force-dynamic"

/** GET /v1/driver/privacy/export?sections=... — the driver's personal data export as a PDF. */
export async function GET(req: Request) {
  const auth = await requireDriverAccess({ allow: "restricted" })
  if (auth.error) return auth.error
  const { userId } = auth.access

  // A live session isn't enough for this: Clerk asks the user to confirm it's them first.
  const unverified = await requireRecentVerification("driver")
  if (unverified) return unverified

  const limited = await checkRateLimit(req, "privacy-export", { limit: 5, windowSeconds: 600, identifier: userId })
  if (limited) return limited

  const sections = parseExportSections(new URL(req.url).searchParams.get("sections"), DRIVER_EXPORT_SECTIONS)
  const ctx = { userId, clerk: driverClerkClient }
  const [built, user] = await Promise.all([
    Promise.all(sections.map((s) => buildDriverSection(s, ctx))),
    driverClerkClient.users.getUser(userId),
  ])

  // Rendered first: audit and email only once there is a PDF to hand over.
  const response = await personalDataExportResponse(
    [
      { label: "Name", value: [user.firstName, user.lastName].filter(Boolean).join(" ") },
      { label: "Email", value: user.primaryEmailAddress?.emailAddress ?? "" },
      { label: "Account type", value: "Driver" },
    ],
    built,
    "driver /v1/driver/privacy/export GET",
  )

  const titles = built.map((s) => s.title)
  if (response.ok) {
    await Promise.all([
      recordAuditEvent({
        app: "api",
        actor_type: "driver_user",
        actor_user_id: userId,
        actor_email: user.primaryEmailAddress?.emailAddress ?? null,
        action: "export",
        entity_type: "driver_profile",
        entity_id: userId,
        summary: `Downloaded their personal data (${titles.join(", ")})`,
        metadata: { sections: titles },
      }),
      notifyPrivacyActivity({ kind: "export", email: user.primaryEmailAddress?.emailAddress, name: user.firstName, sections: titles }),
    ])
  }
  return response
}
