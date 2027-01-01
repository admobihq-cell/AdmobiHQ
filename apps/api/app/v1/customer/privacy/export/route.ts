import {
  CUSTOMER_EXPORT_SECTIONS,
  CUSTOMER_EXPORT_SECTION_INFO,
  parseExportSections,
} from "@workspace/ops-contracts"

import { auditFromCustomerUser } from "@/lib/audit"
import { requireCustomerAccess } from "@/lib/api-utils"
import { customerClerkClient } from "@/lib/customer/customer-clerk"
import { buildCustomerSection } from "@/lib/privacy/data-export"
import { notifyPrivacyActivity } from "@/lib/privacy/notify"
import { requireRecentVerification } from "@/lib/privacy/recent-verification"
import { personalDataExportResponse } from "@/lib/privacy/render-export"
import { prisma } from "@/lib/prisma"
import { checkRateLimit } from "@/lib/rate-limit"

export const maxDuration = 60
export const dynamic = "force-dynamic"

/**
 * GET /v1/customer/privacy/export?sections=account,campaigns,...
 *
 * The caller's personal data export as a PDF (DPA 2019 s.26 right of access).
 * Org-level sections need the same permission as the screen that shows the same
 * data; a section the caller can't open is left out, not an error, so a member
 * can still download everything that is theirs.
 */
export async function GET(req: Request) {
  const auth = await requireCustomerAccess({ allow: "restricted" })
  if (auth.error) return auth.error
  const { userId, orgId, isOwner, permissions } = auth.access

  // A live session isn't enough for this: Clerk asks the user to confirm it's them first.
  const unverified = await requireRecentVerification("customer")
  if (unverified) return unverified

  const limited = await checkRateLimit(req, "privacy-export", { limit: 5, windowSeconds: 600, identifier: userId })
  if (limited) return limited

  const sections = parseExportSections(new URL(req.url).searchParams.get("sections"), CUSTOMER_EXPORT_SECTIONS).filter(
    (s) => {
      const permission = CUSTOMER_EXPORT_SECTION_INFO[s].permission
      return !permission || isOwner || permissions.has(permission)
    },
  )

  const ctx = { userId, orgId, isOwner, canManageOrg: isOwner || permissions.has("org:manage"), canReadBilling: isOwner || permissions.has("billing:read"), clerk: customerClerkClient }
  const [built, org, user] = await Promise.all([
    Promise.all(sections.map((s) => buildCustomerSection(s, ctx))),
    prisma.advertiserOrg.findUnique({ where: { id: orgId }, select: { name: true } }),
    customerClerkClient.users.getUser(userId),
  ])

  // Rendered first: audit and email only once there is a PDF to hand over.
  const response = await personalDataExportResponse(
    [
      { label: "Name", value: [user.firstName, user.lastName].filter(Boolean).join(" ") },
      { label: "Email", value: user.primaryEmailAddress?.emailAddress ?? "" },
      { label: "Organization", value: org?.name ?? "" },
      { label: "Account type", value: "Advertiser" },
    ],
    built,
    "customer /v1/customer/privacy/export GET",
  )

  const titles = built.map((s) => s.title)
  if (response.ok) {
    await Promise.all([
      auditFromCustomerUser(userId, {
        action: "export",
        entity_type: "advertiser_member",
        entity_id: userId,
        summary: `Downloaded their personal data (${titles.join(", ")})`,
        metadata: { sections: titles },
      }),
      notifyPrivacyActivity({ kind: "export", email: user.primaryEmailAddress?.emailAddress, name: user.firstName, sections: titles }),
    ])
  }
  return response
}
