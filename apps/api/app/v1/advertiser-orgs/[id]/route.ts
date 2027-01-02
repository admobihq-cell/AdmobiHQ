import { orgDisplayName } from "@workspace/ops-contracts"
import { NextResponse } from "next/server"

import type { OpsAdvertiserOrgDetailDto } from "@workspace/ops-contracts"

import {
  resolveCustomerIdentities,
  toInvitationDto,
  toMemberDtos,
} from "@/lib/advertiser/advertiser-org"
import { orgAdminDetail } from "@/lib/access/org-controls"
import {
  advertiserActivityWhere,
  toAdvertiserActivityItems,
} from "@/lib/advertiser/advertiser-activity"
import { jsonError, parseId, requireOpsPermissionAccess } from "@/lib/api-utils"
import { prisma } from "@/lib/prisma"
import { advertiserOrgRows } from "@/lib/queries/advertiser-orgs"

type Params = { params: Promise<{ id: string }> }

const ACTIVITY_LIMIT = 30
const CAMPAIGN_LIMIT = 50

/** Ops org detail: members, pending invites, campaigns, projected activity. Admins also get restrictions, notes, the full history and removed members. */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireOpsPermissionAccess("campaigns")
  if (auth.error) return auth.error

  const id = parseId((await params).id)
  if (id == null) return jsonError("Invalid organization id", 400)

  const org = await prisma.advertiserOrg.findUnique({
    where: { id },
    include: {
      _count: {
        select: {
          members: { where: { removed_at: null } },
          campaigns: true,
        },
      },
    },
  })
  if (!org) return jsonError("Organization not found", 404)

  const [members, inviteRows, campaigns, activityRows, [row]] = await Promise.all([
    prisma.advertiserMember.findMany({
      where: { org_id: id, removed_at: null },
      include: { role: true },
      orderBy: [{ is_owner: "desc" }, { created_at: "asc" }],
    }),
    prisma.advertiserInvitation.findMany({
      where: {
        org_id: id,
        accepted_at: null,
        revoked_at: null,
        declined_at: null,
        expires_at: { gt: new Date() },
      },
      orderBy: { created_at: "desc" },
    }),
    prisma.campaign.findMany({
      where: { org_id: id },
      orderBy: { created_at: "desc" },
      take: CAMPAIGN_LIMIT,
      select: {
        id: true,
        name: true,
        status: true,
        submitted_at: true,
        contact_email: true,
        clerk_user_id: true,
      },
    }),
    prisma.auditEvent.findMany({
      where: advertiserActivityWhere(id),
      orderBy: [{ created_at: "desc" }, { id: "desc" }],
      take: ACTIVITY_LIMIT,
      select: {
        id: true,
        actor_type: true,
        actor_user_id: true,
        action: true,
        entity_type: true,
        entity_id: true,
        created_at: true,
      },
    }),
    advertiserOrgRows({}, { id, take: 1, owners: false }),
  ])

  const roleIds = [
    ...new Set(inviteRows.map((i) => i.role_id).filter((id): id is number => id != null)),
  ]
  const roles = roleIds.length
    ? await prisma.advertiserRole.findMany({ where: { id: { in: roleIds } } })
    : []
  const roleNameById = new Map(roles.map((r) => [r.id, r.name]))

  const authorIdentities = await resolveCustomerIdentities(
    campaigns.map((c) => c.clerk_user_id).filter((v): v is string => !!v),
    { orgId: org.id },
  )

  const body: OpsAdvertiserOrgDetailDto = {
    id: org.id,
    name: orgDisplayName(org),
    createdAt: org.created_at.toISOString(),
    updatedAt: org.updated_at.toISOString(),
    memberCount: org._count.members,
    campaignCount: org._count.campaigns,
    members: await toMemberDtos(members),
    invitations: inviteRows.map((row) =>
      toInvitationDto({
        ...row,
        role: row.role_id != null ? { name: roleNameById.get(row.role_id) ?? "Unknown" } : null,
      }),
    ),
    campaigns: campaigns.map((c) => {
      const author = c.clerk_user_id ? authorIdentities.get(c.clerk_user_id) : undefined
      return {
        id: c.id,
        name: c.name,
        status: c.status,
        submittedAt: c.submitted_at?.toISOString() ?? null,
        contactEmail: c.contact_email,
        createdByName: author?.name ?? author?.email ?? null,
      }
    }),
    activity: await toAdvertiserActivityItems(activityRows, org.id),
    account: row && {
      walletBalanceKes: row.walletBalanceKes,
      billingEmail: row.billingEmail,
      hasTaxPin: row.hasTaxPin,
      liveCampaignCount: row.liveCampaignCount,
      lastActivityAt: row.lastActivityAt,
      deletedAt: row.deletedAt,
    },
    ...(auth.access.role === "admin" ? await orgAdminDetail(org) : {}),
  }

  return NextResponse.json(body)
}
