import { ADVERTISER_PERMISSIONS, type AdvertiserPermission } from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"
import { liveChannel, publishLive } from "@/lib/realtime"
import { notifyUserPush } from "@/lib/push/user-push"

async function memberHoldsPermission(
  isOwner: boolean,
  roleId: number | null,
  permission: AdvertiserPermission,
): Promise<boolean> {
  if (isOwner) return true
  if (roleId == null) return false
  const role = await prisma.advertiserRole.findUnique({ where: { id: roleId } })
  return (role?.permissions ?? []).includes(permission)
}

/** Active org members who hold `permission` (owners always qualify). */
export async function listOrgMemberIdsWithPermission(
  orgId: number,
  permission: AdvertiserPermission,
): Promise<string[]> {
  const members = await prisma.advertiserMember.findMany({
    where: { org_id: orgId, removed_at: null },
    select: { clerk_user_id: true, is_owner: true, role_id: true },
  })

  const ids: string[] = []
  for (const member of members) {
    if (await memberHoldsPermission(member.is_owner, member.role_id, permission)) {
      ids.push(member.clerk_user_id)
    }
  }
  return ids
}

/**
 * One CustomerNotification + push per active member with `campaigns:read`.
 * Email is left to the caller (usually the campaign contact).
 */
export async function fanOutCustomerCampaignNotice(input: {
  orgId: number | null | undefined
  /** Null when nobody has an account for it: then there is no inbox to write to. */
  fallbackUserId: string | null
  type: string
  title: string
  body: string
  href: string
  /** Whoever caused it, so their own open tab refreshes without toasting them. */
  actorUserId?: string
}): Promise<void> {
  const recipients =
    input.orgId != null
      ? await listOrgMemberIdsWithPermission(input.orgId, "campaigns:read")
      : []

  const unique = [...new Set(recipients.length > 0 ? recipients : input.fallbackUserId ? [input.fallbackUserId] : [])]
  if (!unique.length) return

  await prisma.customerNotification.createMany({
    data: unique.map((clerk_user_id) => ({
      clerk_user_id,
      org_id: input.orgId ?? null,
      type: input.type,
      title: input.title,
      body: input.body,
      href: input.href,
    })),
  })

  await publishLive(unique.map(liveChannel.user), {
    topic: "notification",
    type: input.type,
    ...(input.actorUserId ? { actor: input.actorUserId } : {}),
  })

  await Promise.all(
    unique.map((userId) =>
      notifyUserPush("customer", userId, {
        title: input.title,
        body: input.body,
        href: input.href,
      }),
    ),
  )
}

export function isKnownAdvertiserPermission(value: string): value is AdvertiserPermission {
  return (ADVERTISER_PERMISSIONS as readonly string[]).includes(value)
}

/** Inbox row + push for named recipients. Used by org events (invite declined,
 * admin access requested/reviewed) that target specific people rather than
 * everyone holding a permission. */
export async function notifyCustomerUsers(
  clerkUserIds: string[],
  input: { orgId: number | null; type: string; title: string; body: string; href: string },
): Promise<void> {
  const unique = [...new Set(clerkUserIds)].filter(Boolean)
  if (!unique.length) return

  await prisma.customerNotification.createMany({
    data: unique.map((clerk_user_id) => ({
      clerk_user_id,
      org_id: input.orgId,
      type: input.type,
      title: input.title,
      body: input.body,
      href: input.href,
    })),
  })

  await publishLive(unique.map(liveChannel.user), { topic: "notification", type: input.type })

  await Promise.all(
    unique.map((userId) =>
      notifyUserPush("customer", userId, {
        title: input.title,
        body: input.body,
        href: input.href,
      }),
    ),
  )
}

/** Active owners of an org — the reviewers for admin access requests. */
export async function listOrgOwnerIds(orgId: number): Promise<string[]> {
  const owners = await prisma.advertiserMember.findMany({
    where: { org_id: orgId, is_owner: true, removed_at: null },
    select: { clerk_user_id: true },
  })
  return owners.map((o) => o.clerk_user_id)
}
