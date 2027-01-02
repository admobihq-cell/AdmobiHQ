import type { Prisma } from "@prisma/client"
import {
  ADVERTISER_PERMISSIONS,
  type AdvertiserAdminRequestDto,
  type AdvertiserInvitationDto,
  type AdvertiserMemberDto,
  type AdvertiserOrgDto,
  type AdvertiserPermission,
  type AdvertiserRoleDto,
  FORMER_LABEL,
  formerName,
  nairobiDay,
} from "@workspace/ops-contracts"

import { bannedUserIds } from "@/lib/access/restrictions"
import { closeOpenChanges } from "@/lib/campaigns/campaign-store"
import { customerClerkClient, getCustomerEmail, getCustomerName } from "@/lib/customer/customer-clerk"
import type { PrivateResourceType } from "@/lib/storage/private-media"
import { prisma } from "@/lib/prisma"

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000

/**
 * A non-owner may only hand out permissions they already hold. Without this
 * ceiling, `team:manage` alone was every permission: assign yourself (or an
 * alt account you invite) the Admin role and inherit `billing:write` and
 * `org:manage`. Owners bypass it, as they bypass every permission check.
 */
export function canGrantRole(
  granter: { isOwner: boolean; permissions: Set<AdvertiserPermission> },
  role: { permissions: string[] },
): boolean {
  if (granter.isOwner) return true
  return role.permissions.every((p) => granter.permissions.has(p as AdvertiserPermission))
}

export async function countOrgOwners(orgId: number, excludeMemberId?: number): Promise<number> {
  return prisma.advertiserMember.count({
    where: {
      org_id: orgId,
      is_owner: true,
      removed_at: null,
      ...(excludeMemberId != null ? { id: { not: excludeMemberId } } : {}),
    },
  })
}

/** To a teammate about someone banned. They aren't told about the ban. */
export const CANT_OWN = "This person can't be an owner right now."

/**
 * For a change that takes `memberId` out of the owners: runs `write`, or returns null when they are
 * the org's last one. The org row is locked and their ownership read again, so two owners stepping
 * down at once can't both see the other still there, nor can someone leave while being made owner.
 * A banned owner can't run the organization, so they don't count as the one who stays, unless the one going is
 * banned too. With `evenIfBanned` any other owner will do, for someone deleting their account: that always works.
 */
export function keepingAnOwner<T>(orgId: number, memberId: number, write: (tx: Prisma.TransactionClient) => Promise<T>, { evenIfBanned = false } = {}): Promise<T | null> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM advertiser_orgs WHERE id = ${orgId} FOR UPDATE`
      const owners = await tx.advertiserMember.findMany({ where: { org_id: orgId, is_owner: true, removed_at: null }, select: { id: true, clerk_user_id: true } })
      const going = owners.find((o) => o.id === memberId)
      const staying = owners.filter((o) => o !== going)
      if (!going) return write(tx)
      if (staying.length === 0) return null
      if (evenIfBanned) return write(tx)
      const banned = await bannedUserIds(owners.map((o) => o.clerk_user_id), tx)
      const ableStays = staying.some((o) => !banned.has(o.clerk_user_id))
      return ableStays || banned.has(going.clerk_user_id) ? write(tx) : null
    },
    { maxWait: 10_000, timeout: 20_000 },
  )
}

/** The role id an approved admin request should grant: the org's own
 * "Admin" role if it has customized one, else the shared starter. */
export async function getAdminRoleId(orgId: number): Promise<number | null> {
  const roles = await prisma.advertiserRole.findMany({
    where: { name: "Admin", OR: [{ org_id: orgId }, { org_id: null }] },
  })
  return (roles.find((r) => r.org_id === orgId) ?? roles.find((r) => r.org_id == null))?.id ?? null
}

export async function getAssignableRole(orgId: number, roleId: number) {
  return prisma.advertiserRole.findFirst({
    where: {
      id: roleId,
      OR: [{ org_id: null }, { org_id: orgId }],
    },
  })
}

/** @deprecated Prefer getAssignableRole — kept name for call-site clarity during invites. */
export async function getStarterRoleOrThrow(roleId: number) {
  return prisma.advertiserRole.findFirst({
    where: { id: roleId, org_id: null },
  })
}

/**
 * Roles an org can assign: org-custom roles, plus starters that this org has not
 * overridden by cloning under the same name.
 */
export async function listAssignableRoles(orgId: number) {
  const [starters, customs] = await Promise.all([
    prisma.advertiserRole.findMany({
      where: { org_id: null },
      orderBy: { name: "asc" },
      include: {
        _count: {
          select: { members: { where: { org_id: orgId, removed_at: null } } },
        },
      },
    }),
    prisma.advertiserRole.findMany({
      where: { org_id: orgId },
      orderBy: { name: "asc" },
      include: {
        _count: {
          select: { members: { where: { org_id: orgId, removed_at: null } } },
        },
      },
    }),
  ])

  const overridden = new Set(customs.map((r) => r.name.toLowerCase()))
  const effective = [
    ...customs,
    ...starters.filter((r) => !overridden.has(r.name.toLowerCase())),
  ]

  const starterOrder = ["Admin", "Member"]
  effective.sort((a, b) => {
    const ai = starterOrder.indexOf(a.name)
    const bi = starterOrder.indexOf(b.name)
    if (ai !== -1 || bi !== -1) {
      if (ai === -1) return 1
      if (bi === -1) return -1
      return ai - bi
    }
    return a.name.localeCompare(b.name)
  })

  return effective
}

export function toRoleDto(role: {
  id: number
  name: string
  permissions: string[]
  org_id: number | null
  _count?: { members: number }
}): AdvertiserRoleDto {
  return {
    id: role.id,
    name: role.name,
    permissions: role.permissions as AdvertiserRoleDto["permissions"],
    orgId: role.org_id,
    isStarter: role.org_id == null,
    memberCount: role._count?.members ?? 0,
  }
}

export function invitationStatus(row: {
  accepted_at: Date | null
  revoked_at: Date | null
  declined_at: Date | null
  expires_at: Date
}): AdvertiserInvitationDto["status"] {
  if (row.accepted_at) return "accepted"
  if (row.declined_at) return "declined"
  if (row.revoked_at) return "revoked"
  if (row.expires_at.getTime() <= Date.now()) return "expired"
  return "pending"
}

export async function toOrgDto(
  orgId: number,
  clerkUserId?: string,
): Promise<AdvertiserOrgDto | null> {
  const org = await prisma.advertiserOrg.findUnique({ where: { id: orgId } })
  if (!org) return null
  const memberCount = await prisma.advertiserMember.count({
    where: { org_id: orgId, removed_at: null },
  })

  let myRoleName = "Member"
  let isOwner = false
  let permissions: AdvertiserPermission[] = []
  if (clerkUserId) {
    const me = await prisma.advertiserMember.findFirst({
      where: { org_id: orgId, clerk_user_id: clerkUserId, removed_at: null },
      include: { role: true },
    })
    isOwner = me?.is_owner ?? false
    if (isOwner) {
      myRoleName = "Owner"
      permissions = [...ADVERTISER_PERMISSIONS]
    } else {
      if (me?.role?.name) myRoleName = me.role.name
      permissions = (me?.role?.permissions ?? []).filter((p): p is AdvertiserPermission =>
        (ADVERTISER_PERMISSIONS as readonly string[]).includes(p),
      )
    }
  }

  return {
    id: org.id,
    name: org.name,
    memberCount,
    myRoleName,
    isOwner,
    permissions,
    // Finance details are a billing:read concern, not general org metadata.
    billingEmail: isOwner || permissions.includes("billing:read") ? org.billing_email : null,
    taxPin: isOwner || permissions.includes("billing:read") ? org.tax_pin : null,
  }
}

export async function toMemberDto(member: {
  id: number
  clerk_user_id: string
  is_owner: boolean
  role_id: number | null
  created_at: Date
  role: { id: number; name: string } | null
}): Promise<AdvertiserMemberDto> {
  const [email, name] = await Promise.all([
    getCustomerEmail(member.clerk_user_id),
    getCustomerName(member.clerk_user_id),
  ])
  return {
    id: member.id,
    clerkUserId: member.clerk_user_id,
    email,
    name,
    isOwner: member.is_owner,
    roleId: member.role_id,
    roleName: member.is_owner ? "Owner" : (member.role?.name ?? null),
    joinedAt: member.created_at.toISOString(),
  }
}

/** Clerk caps getUserList at 100 ids per call. */
const CLERK_USER_BATCH = 100

/** Requester and reviewer identities resolved in one Clerk round trip. */
export async function toAdminRequestDtos(
  rows: {
    id: number
    status: string
    reason: string
    clerk_user_id: string
    reviewed_by_clerk_user_id: string | null
    reviewed_at: Date | null
    review_note: string | null
    created_at: Date
  }[],
): Promise<AdvertiserAdminRequestDto[]> {
  const identities = await resolveCustomerIdentities(
    rows.flatMap((r) => [r.clerk_user_id, r.reviewed_by_clerk_user_id].filter((v): v is string => !!v)),
  )

  return rows.map((row) => {
    const requester = identities.get(row.clerk_user_id)
    const reviewer = row.reviewed_by_clerk_user_id
      ? identities.get(row.reviewed_by_clerk_user_id)
      : undefined
    return {
      id: row.id,
      status: row.status as AdvertiserAdminRequestDto["status"],
      reason: row.reason,
      clerkUserId: row.clerk_user_id,
      name: requester?.name ?? null,
      email: requester?.email ?? null,
      reviewedByName: reviewer?.name ?? reviewer?.email ?? null,
      reviewedAt: row.reviewed_at?.toISOString() ?? null,
      reviewNote: row.review_note,
      createdAt: row.created_at.toISOString(),
    }
  })
}

/**
 * Display names/emails for many Clerk user ids in one round trip. Returns an
 * empty map on failure rather than throwing — a Clerk hiccup should render a
 * roster without names, not a 500.
 *
 * A user Clerk no longer has (they deleted their account) comes back named
 * "Former team member". With `orgId`, someone still in Clerk but no longer an
 * active member of that org is shown as "Jane (former team member)".
 */
export async function resolveCustomerIdentities(
  clerkUserIds: string[],
  options: { orgId?: number } = {},
): Promise<Map<string, { email: string | null; name: string | null; imageUrl: string | null }>> {
  const unique = [...new Set(clerkUserIds)]
  const byId = new Map<string, { email: string | null; name: string | null; imageUrl: string | null }>()
  if (!unique.length) return byId

  for (let i = 0; i < unique.length; i += CLERK_USER_BATCH) {
    const batch = unique.slice(i, i + CLERK_USER_BATCH)
    try {
      const { data } = await customerClerkClient.users.getUserList({
        userId: batch,
        limit: batch.length,
      })
      for (const user of data) {
        const primary = user.emailAddresses.find((e) => e.id === user.primaryEmailAddressId)
        byId.set(user.id, {
          email: primary?.emailAddress ?? user.emailAddresses[0]?.emailAddress ?? null,
          name: user.firstName ?? user.username ?? null,
          imageUrl: user.hasImage ? user.imageUrl : null,
        })
      }
      // Only a successful lookup can say a user is gone; a failed one stays blank.
      for (const id of batch) {
        if (!byId.has(id)) byId.set(id, { email: null, name: FORMER_LABEL.teamMember, imageUrl: null })
      }
    } catch (error) {
      console.error("[advertiser-org] failed to resolve customer identities:", error)
    }
  }

  if (options.orgId != null) {
    const active = await prisma.advertiserMember.findMany({
      where: { org_id: options.orgId, clerk_user_id: { in: unique }, removed_at: null },
      select: { clerk_user_id: true },
    })
    const activeIds = new Set(active.map((m) => m.clerk_user_id))
    for (const [id, identity] of byId) {
      if (activeIds.has(id) || identity.name === FORMER_LABEL.teamMember) continue
      byId.set(id, { ...identity, name: formerName(identity.name ?? identity.email, "teamMember") })
    }
  }
  return byId
}

/** Display label for a campaign's author. Null for pre-org campaigns whose * clerk_user_id was never set, and when Clerk can't resolve the user. */
export async function resolveCampaignAuthorName(
  clerkUserId: string | null,
): Promise<string | null> {
  if (!clerkUserId) return null
  const identity = (await resolveCustomerIdentities([clerkUserId])).get(clerkUserId)
  return identity?.name ?? identity?.email ?? null
}

/** Batched toMemberDto — one Clerk call for the whole roster instead of two per row. */export async function toMemberDtos(
  members: {
    id: number
    clerk_user_id: string
    is_owner: boolean
    role_id: number | null
    created_at: Date
    role: { id: number; name: string } | null
  }[],
): Promise<AdvertiserMemberDto[]> {
  const identities = await resolveCustomerIdentities(members.map((m) => m.clerk_user_id))
  return members.map((member) => {
    const identity = identities.get(member.clerk_user_id)
    return {
      id: member.id,
      clerkUserId: member.clerk_user_id,
      email: identity?.email ?? null,
      name: identity?.name ?? null,
      isOwner: member.is_owner,
      roleId: member.role_id,
      roleName: member.is_owner ? "Owner" : (member.role?.name ?? null),
      joinedAt: member.created_at.toISOString(),
    }
  })
}

export function toInvitationDto(row: {
  id: number
  email: string
  role_id: number | null
  created_at: Date
  expires_at: Date
  accepted_at: Date | null
  revoked_at: Date | null
  declined_at: Date | null
  role: { name: string } | null
}): AdvertiserInvitationDto {
  return {
    id: row.id,
    email: row.email,
    roleId: row.role_id,
    roleName: row.role?.name ?? null,
    createdAt: row.created_at.toISOString(),
    expiresAt: row.expires_at.toISOString(),
    status: invitationStatus(row),
  }
}

/** Best-effort display string for the acting inviter in email copy. */
export async function resolveInviterLabel(clerkUserId: string | null): Promise<string> {
  if (!clerkUserId) return "Admobi"
  const [name, email] = await Promise.all([
    getCustomerName(clerkUserId),
    getCustomerEmail(clerkUserId),
  ])
  return name ?? email ?? "A teammate"
}

export async function findClerkUserIdByEmail(email: string): Promise<string | null> {
  try {
    const { data } = await customerClerkClient.users.getUserList({
      emailAddress: [email],
      limit: 1,
    })
    return data[0]?.id ?? null
  } catch {
    return null
  }
}

/**
 * What leaving or deleting an org would strand. Campaigns and support cases
 * stay with the retired org (see retireOrg) rather than being deleted, and
 * with no members left no advertiser can reach them afterwards. Callers surface these counts before asking for confirmation.
 * Library files nobody uses are deleted outright; see retireOrg.
 */
export async function getOrgDetachmentImpact(
  orgId: number,
): Promise<{ campaignCount: number; supportCaseCount: number; mediaAssetCount: number }> {
  const [campaignCount, supportCaseCount, mediaAssetCount] = await Promise.all([
    prisma.campaign.count({ where: { org_id: orgId } }),
    prisma.supportCase.count({ where: { org_id: orgId } }),
    prisma.mediaAsset.count({ where: { org_id: orgId } }),
  ])
  return { campaignCount, supportCaseCount, mediaAssetCount }
}

export type OrgDeletionBlockers = {
  /** Campaigns in review or sent back for changes, or approved and not yet ended. */
  activeCampaigns: number
  /** Wallet ledger balance in KES (money paid in and not yet spent or refunded). */
  walletBalanceKes: number
  /** Refunds Paystack hasn't finished. */
  pendingRefunds: number
  /** Checkouts opened in the last hour that Paystack hasn't answered: the money may still arrive. */
  openPayments: number
}

/**
 * What must be settled before an org can be deleted. A running campaign keeps
 * spending, leftover money needs refunding, and an in-flight refund needs an
 * owner to land with — none of that can be left to an org nobody can open.
 */
export async function getOrgDeletionBlockers(orgId: number, today: Date = new Date()): Promise<OrgDeletionBlockers & { blocked: boolean }> {
  // Campaign dates are Nairobi days.
  const startOfToday = new Date(nairobiDay(today))
  const [activeCampaigns, [ledger], pendingRefunds, openPayments] = await Promise.all([
    prisma.campaign.count({
      where: {
        org_id: orgId,
        OR: [
          { status: { in: ["submitted", "changes_requested"] } },
          { status: "approved", OR: [{ ends_on: null }, { ends_on: { gte: startOfToday } }] },
        ],
      },
    }),
    prisma.$queryRaw<{ balance: number | null }[]>`
      SELECT COALESCE(SUM(amount_kes), 0)::float8 AS balance FROM wallet_transactions WHERE org_id = ${orgId}`,
    prisma.refund.count({ where: { org_id: orgId, status: { in: ["pending", "processing", "needs_attention"] } } }),
    prisma.payment.count({
      where: { org_id: orgId, status: "initiated", created_at: { gte: new Date(Date.now() - 60 * 60_000) } },
    }),
  ])
  const walletBalanceKes = Math.round(Number(ledger?.balance ?? 0) * 100) / 100
  return {
    activeCampaigns,
    walletBalanceKes,
    pendingRefunds,
    openPayments,
    // Under 1 KES is rounding dust, not money anyone would claim.
    blocked: activeCampaigns > 0 || walletBalanceKes >= 1 || pendingRefunds > 0 || openPayments > 0,
  }
}

/** The customer-facing reason deletion is refused, or null when it may go ahead. */
export function orgDeletionBlockedMessage(b: OrgDeletionBlockers): string | null {
  const reasons = [
    b.activeCampaigns > 0
      ? `${b.activeCampaigns} campaign${b.activeCampaigns === 1 ? " is" : "s are"} still in review or running — wait for ${b.activeCampaigns === 1 ? "it" : "them"} to end or cancel ${b.activeCampaigns === 1 ? "it" : "them"}`
      : null,
    b.walletBalanceKes >= 1
      ? `your wallet still holds KES ${b.walletBalanceKes.toLocaleString("en-KE")} — request a refund from Billing first`
      : null,
    b.pendingRefunds > 0 ? "a refund is still being processed" : null,
    b.openPayments > 0 ? "a payment you started may still go through — try again in an hour" : null,
  ].filter(Boolean)
  return reasons.length ? `This organization can't be deleted yet: ${reasons.join("; ")}.` : null
}

/** The auto-generated names lazy bootstrap gives an org when sign-up skipped
 * the company field. Matching one means the user never chose it. */
function hasDefaultOrgName(name: string): boolean {
  const trimmed = name.trim()
  return trimmed === "" || trimmed === "My Organization" || /^.+'s Organization$/.test(trimmed)
}

/**
 * True when an org is the throwaway one lazy bootstrap hands every advertiser
 * on first request: sole member, never renamed, and nothing in it. Accepting an
 * invitation absorbs one of these silently instead of making the invitee
 * confirm abandoning a workspace they never knowingly created.
 */
export async function isUntouchedSoloOrg(
  orgId: number,
  memberIsOwner: boolean,
): Promise<boolean> {
  if (!memberIsOwner) return false

  const org = await prisma.advertiserOrg.findUnique({ where: { id: orgId } })
  if (!org || !hasDefaultOrgName(org.name)) return false
  return isEmptySoloOrg(orgId)
}

/**
 * One member, nothing in it, whatever it is called. Someone who deletes their org gets a new one on the
 * next request, so without this its only owner could never delete their account.
 */
export async function isEmptySoloOrg(orgId: number): Promise<boolean> {
  const [memberCount, impact, pendingInvites] = await Promise.all([
    prisma.advertiserMember.count({ where: { org_id: orgId, removed_at: null } }),
    getOrgDetachmentImpact(orgId),
    prisma.advertiserInvitation.count({
      where: { org_id: orgId, accepted_at: null, revoked_at: null, declined_at: null },
    }),
  ])

  return (
    memberCount === 1 &&
    impact.campaignCount === 0 &&
    impact.supportCaseCount === 0 &&
    impact.mediaAssetCount === 0 &&
    pendingInvites === 0
  )
}

/** Retires an org: the row stays as a tombstone (`deleted_at`) so campaigns,
 * payments, invoices and support history keep showing "<name> (former
 * advertiser)" in ops instead of a blank — and payments, which are tax records,
 * can't lose their org anyway (ON DELETE RESTRICT). What identifies people goes:
 * members, invitations, admin requests, custom roles and folders are deleted,
 * and the billing email and KRA PIN are cleared. With no members left, nobody
 * can reach the org's records from the advertiser app again.
 *
 * Library files split two ways. A file no campaign uses belongs to nobody once
 * the org is gone, so it is deleted, here and in storage. A file a campaign
 * still uses stays, or the campaign would lose its creative. */
export async function retireOrg(orgId: number): Promise<void> {
  await destroyUnusedMedia(
    await prisma.$transaction((tx) => retireOrgRows(tx, orgId), { maxWait: 10_000, timeout: 20_000 }),
  )
}

type UnusedMedia = { cloudinary_public_id: string; resource_type: string }[]

/** The database half of `retireOrg`, for a caller whose own transaction must decide whether it happens.
 * Pass what it returns to `destroyUnusedMedia` once that has committed: files can't be rolled back. */
export async function retireOrgRows(tx: Prisma.TransactionClient, orgId: number): Promise<UnusedMedia> {
  // An artwork change takes this lock too, so none can open behind the clean-up. Its file counts as unused only
  // once the change is closed, and can't be deleted before.
  await tx.$queryRaw`SELECT id FROM advertiser_orgs WHERE id = ${orgId} FOR UPDATE`
  await closeOpenChanges(tx, { campaign: { org_id: orgId } }, "The organization was deleted.")
  await tx.reportShareLink.updateMany({ where: { org_id: orgId, revoked_at: null }, data: { revoked_at: new Date() } })
  await tx.orgReportRecipient.deleteMany({ where: { org_id: orgId } })
  const unusedAssets = await tx.mediaAsset.findMany({
    where: { org_id: orgId, attachments: { none: {} } },
    select: { id: true, cloudinary_public_id: true, resource_type: true },
  })
  await tx.mediaAsset.deleteMany({ where: { id: { in: unusedAssets.map((a) => a.id) } } })
  await tx.mediaAsset.updateMany({ where: { org_id: orgId }, data: { folder_id: null } })
  await tx.mediaFolder.deleteMany({ where: { org_id: orgId } })
  await tx.advertiserMember.deleteMany({ where: { org_id: orgId } })
  await tx.advertiserInvitation.deleteMany({ where: { org_id: orgId } })
  await tx.advertiserAdminRequest.deleteMany({ where: { org_id: orgId } })
  await tx.advertiserRole.deleteMany({ where: { org_id: orgId } })
  // An org with no history (most often the empty workspace every new
  // advertiser gets, retired when they accept an invite) is removed outright
  // instead of leaving a "former advertiser" row in ops with nothing behind it.
  const [history, refunds] = await Promise.all([
    tx.advertiserOrg.findUniqueOrThrow({
      where: { id: orgId },
      select: {
        _count: {
          select: {
            campaigns: true, supportCases: true, mediaAssets: true, walletTransactions: true,
            invoices: true, billingDocuments: true, payments: true,
          },
        },
      },
    }),
    tx.refund.count({ where: { org_id: orgId } }),
  ])
  if (refunds === 0 && Object.values(history._count).every((n) => n === 0)) {
    await tx.advertiserOrg.delete({ where: { id: orgId } })
  } else {
    await tx.advertiserOrg.update({
      where: { id: orgId },
      data: { deleted_at: new Date(), billing_email: null, tax_pin: null },
    })
  }
  return unusedAssets
}

export async function destroyUnusedMedia(unused: UnusedMedia): Promise<void> {
  if (unused.length === 0) return
  // Loaded on demand: this module is imported by nearly every customer route,
  // and almost none of them should pay for the Cloudinary SDK.
  const { destroyPrivateAsset } = await import("@/lib/storage/private-media")
  for (const asset of unused) {
    await destroyPrivateAsset(asset.cloudinary_public_id, asset.resource_type as PrivateResourceType)
  }
}

