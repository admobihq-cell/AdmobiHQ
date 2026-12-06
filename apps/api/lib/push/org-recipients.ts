import type { OutreachMemberScope } from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"

export type OrgRecipient = { clerkUserId: string; orgId: number }

/**
 * The people an org message reaches. "Owners & admins" is the Owner plus anyone holding the
 * role named Admin (the starter role or an org's own customised one). Removed members are
 * never included, in either scope.
 */
export async function resolveOrgRecipients(
  orgIds: number[],
  scope: OutreachMemberScope,
): Promise<OrgRecipient[]> {
  if (orgIds.length === 0) return []

  const members = await prisma.advertiserMember.findMany({
    where: {
      org_id: { in: orgIds },
      removed_at: null,
      ...(scope === "owners_admins" ? { OR: [{ is_owner: true }, { role: { name: "Admin" } }] } : {}),
    },
    select: { clerk_user_id: true, org_id: true },
    orderBy: [{ org_id: "asc" }, { id: "asc" }],
  })

  return members.map((m) => ({ clerkUserId: m.clerk_user_id, orgId: m.org_id }))
}
