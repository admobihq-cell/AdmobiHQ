import { NextResponse } from "next/server"

import { REPORT_KINDS, reportSettingsSchema, type ReportSettingsDto } from "@workspace/ops-contracts"

import { resolveCustomerIdentities } from "@/lib/advertiser/advertiser-org"
import { auditFromCustomerUser } from "@/lib/audit"
import { jsonError, parseJsonBody, requireCustomerPermissionAccess } from "@/lib/api-utils"
import { prisma } from "@/lib/prisma"
import { activeMembers, memberCan, reportRecipients } from "@/lib/reports/recipients"

async function settings(orgId: number): Promise<ReportSettingsDto> {
  // Read first: if someone saves meanwhile, the date is too old and the next save is refused, never too new.
  const org = await prisma.advertiserOrg.findUnique({ where: { id: orgId }, select: { report_recipients_set_at: true } })
  const members = (await activeMembers([orgId])).get(orgId) ?? []
  const ids = async (kind: (typeof REPORT_KINDS)[number]) => ((await reportRecipients([orgId], kind)).get(orgId) ?? []).map((m) => m.clerkUserId)
  const people = await resolveCustomerIdentities(members.map((m) => m.clerkUserId))
  return {
    monthly: await ids("monthly"),
    campaign: await ids("campaign"),
    configured: org?.report_recipients_set_at != null,
    savedAt: org?.report_recipients_set_at?.toISOString() ?? null,
    members: members.map((m) => ({
      clerkUserId: m.clerkUserId,
      name: people.get(m.clerkUserId)?.name ?? null,
      email: people.get(m.clerkUserId)?.email ?? null,
      canSeeMoney: memberCan(m, "billing:read"),
    })),
  }
}

/** Who gets the monthly and campaign reports. Until someone saves, the owner and admins do. */
export async function GET() {
  const auth = await requireCustomerPermissionAccess("org:manage", { allow: "suspended_org" })
  if (auth.error) return auth.error
  return NextResponse.json(await settings(auth.access.orgId))
}

/** Replaces both lists, unless someone else did since they were opened. Only active members: a report never goes to an outside address. */
export async function PUT(req: Request) {
  const auth = await requireCustomerPermissionAccess("org:manage", { allow: "suspended_org" })
  if (auth.error) return auth.error
  const { orgId, userId } = auth.access
  const parsed = await parseJsonBody(req, reportSettingsSchema)
  if ("error" in parsed) return parsed.error
  const { data } = parsed
  const rows = REPORT_KINDS.flatMap((kind) => data[kind].map((clerk_user_id) => ({ org_id: orgId, clerk_user_id, kind })))

  const problem = await prisma.$transaction(async (tx) => {
    // One save at a time, or two at once would leave a mix of both lists.
    await tx.$queryRaw`SELECT id FROM advertiser_orgs WHERE id = ${orgId} FOR UPDATE`
    if (data.savedAt !== undefined) {
      const org = await tx.advertiserOrg.findUniqueOrThrow({ where: { id: orgId }, select: { report_recipients_set_at: true } })
      if ((org.report_recipients_set_at?.toISOString() ?? null) !== data.savedAt) return "changed"
    }
    const wanted = [...new Set(rows.map((row) => row.clerk_user_id))]
    const active = await tx.advertiserMember.count({ where: { org_id: orgId, removed_at: null, clerk_user_id: { in: wanted } } })
    if (active !== wanted.length) return "not_on_team"
    await tx.orgReportRecipient.deleteMany({ where: { org_id: orgId } })
    await tx.orgReportRecipient.createMany({ data: rows })
    await tx.advertiserOrg.update({ where: { id: orgId }, data: { report_recipients_set_at: new Date() } })
    return null
  })
  if (problem === "changed") return jsonError("These lists were changed after you opened them. Check them and choose again.", 409)
  if (problem) return jsonError("Everyone on the list must be on your team. Refresh and choose again.", 400)
  await auditFromCustomerUser(userId, {
    action: "update", entity_type: "advertiser_org", entity_id: orgId,
    summary: `Report recipients changed: ${data.monthly.length} for the monthly report, ${data.campaign.length} for campaign reports`,
  })
  return NextResponse.json(await settings(orgId))
}
