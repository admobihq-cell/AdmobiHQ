import type { AdvertiserPermission, ReportKind } from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"

export type OrgMember = { orgId: number; clerkUserId: string; isOwner: boolean; isAdmin: boolean; permissions: string[] }

/** Owners hold every permission, as in `requireCustomerPermission`. */
export const memberCan = (member: OrgMember, permission: AdvertiserPermission) => member.isOwner || member.permissions.includes(permission)

/** Active members per organization, as they are now. Nobody for a deleted one. */
export async function activeMembers(orgIds: number[], onlyUserId?: string): Promise<Map<number, OrgMember[]>> {
  const members = new Map<number, OrgMember[]>()
  if (orgIds.length === 0) return members
  const rows = await prisma.advertiserMember.findMany({
    where: { org_id: { in: [...new Set(orgIds)] }, removed_at: null, org: { deleted_at: null }, ...(onlyUserId ? { clerk_user_id: onlyUserId } : {}) },
    orderBy: { id: "asc" },
    select: { org_id: true, clerk_user_id: true, is_owner: true, role: { select: { name: true, permissions: true } } },
  })
  for (const row of rows) {
    const member = {
      orgId: row.org_id,
      clerkUserId: row.clerk_user_id,
      isOwner: row.is_owner,
      isAdmin: row.role?.name === "Admin",
      permissions: row.role?.permissions ?? [],
    }
    members.set(row.org_id, [...(members.get(row.org_id) ?? []), member])
  }
  return members
}

/**
 * For the moment before sending: whether this person may see money now. Throws when they have left the team, so their
 * email isn't sent.
 */
export async function memberNow(orgId: number, clerkUserId: string): Promise<OrgMember> {
  const member = (await activeMembers([orgId], clerkUserId)).get(orgId)?.[0]
  if (!member) throw new Error("No longer on the team")
  return member
}

/** Who gets a report: the saved choice, or the owner and admins while nobody has chosen. Active members only. */
export async function reportRecipients(orgIds: number[], kind: ReportKind): Promise<Map<number, OrgMember[]>> {
  if (orgIds.length === 0) return new Map()
  const [members, orgs, chosen] = await Promise.all([
    activeMembers(orgIds),
    prisma.advertiserOrg.findMany({ where: { id: { in: orgIds } }, select: { id: true, report_recipients_set_at: true } }),
    prisma.orgReportRecipient.findMany({ where: { org_id: { in: orgIds }, kind }, select: { org_id: true, clerk_user_id: true } }),
  ])
  const configured = new Set(orgs.flatMap((org) => (org.report_recipients_set_at ? org.id : [])))
  const picked = new Set(chosen.map((row) => `${row.org_id}:${row.clerk_user_id}`))
  return new Map(
    [...members].map(([orgId, all]) => [
      orgId,
      all.filter((m) => (configured.has(orgId) ? picked.has(`${orgId}:${m.clerkUserId}`) : m.isOwner || m.isAdmin)),
    ]),
  )
}
