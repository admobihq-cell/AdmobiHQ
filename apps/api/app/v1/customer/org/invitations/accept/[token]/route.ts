import { NextResponse } from "next/server"

import type { AdvertiserInviteConflict } from "@workspace/ops-contracts"

import { AccountRestrictedError, assertOrgMayAct, assertPersonMayAct, restrictedResponse, restrictionNow } from "@/lib/access/restrictions"
import { hashAdvertiserInviteToken } from "@/lib/advertiser/advertiser-invite-token"
import {
  getOrgDeletionBlockers,
  orgDeletionBlockedMessage,
  destroyUnusedMedia,
  retireOrgRows,
  getOrgDetachmentImpact,
  isEmptySoloOrg,
  isUntouchedSoloOrg,
  resolveInviterLabel,
  toOrgDto,
} from "@/lib/advertiser/advertiser-org"
import { auditFromCustomerUser } from "@/lib/audit"
import { jsonError, requireCustomerIdentityAccess } from "@/lib/api-utils"
import { getCustomerIdentity, invalidateAdvertiserAccessCache } from "@/lib/customer/customer-auth"
import { getCustomerEmail } from "@/lib/customer/customer-clerk"
import { revokeClaimLinks } from "@/lib/bookings/booking-claim"
import { lockOrg } from "@/lib/payments/funding"
import { checkRateLimit } from "@/lib/rate-limit"
import { prisma } from "@/lib/prisma"

type Params = { params: Promise<{ token: string }> }

/**
 * Nothing here accepts on the caller's behalf. The invitee must see what
 * they're joining — and what it would cost them — then choose. GET is the
 * preview that makes that screen possible; POST acts only on an explicit
 * choice and refuses to replace an existing workspace without
 * `leaveSoleOrg: true`.
 */

async function loadInvitation(rawToken: string) {
  if (!rawToken?.trim()) return null
  return prisma.advertiserInvitation.findUnique({
    where: { token_hash: hashAdvertiserInviteToken(rawToken) },
    include: { org: true },
  })
}

/** role_id has no Prisma relation on AdvertiserInvitation, so it needs its own read. */
async function invitationRoleName(roleId: number | null): Promise<string | null> {
  if (roleId == null) return null
  const role = await prisma.advertiserRole.findUnique({ where: { id: roleId } })
  return role?.name ?? null
}

function invitationGateError(invitation: Awaited<ReturnType<typeof loadInvitation>>) {
  if (!invitation || invitation.revoked_at) {
    // A run of these is someone guessing invitation tokens (#202).
    console.warn("[authz] invitation token not found")
    return jsonError("Invitation not found", 404)
  }
  if (invitation.accepted_at) return jsonError("Invitation already accepted", 409)
  if (invitation.declined_at) return jsonError("Invitation was declined", 409)
  if (invitation.expires_at.getTime() <= Date.now()) {
    return jsonError("Invitation has expired", 410)
  }
  return null
}

export async function GET(_req: Request, { params }: Params) {
  const invitation = await loadInvitation((await params).token)
  const gate = invitationGateError(invitation)
  if (gate) return gate
  if (!invitation) return jsonError("Invitation not found", 404)

  // Deliberately readable without a session: whoever holds the token can
  // already accept it, so naming the org before sign-up leaks nothing and
  // turns a bare "sign in" wall into an informed decision.
  const userId = await getCustomerIdentity()

  let conflict: AdvertiserInviteConflict | null = null
  let currentOrgName: string | null = null
  let campaignCount = 0
  let supportCaseCount = 0
  let emailMismatch = false

  if (userId) {
    const actorEmail = await getCustomerEmail(userId)
    emailMismatch = !actorEmail || actorEmail.toLowerCase() !== invitation.email.toLowerCase()

    const existing = await prisma.advertiserMember.findUnique({
      where: { clerk_user_id: userId },
    })

    if (!existing || existing.removed_at) {
      conflict = "none"
    } else {
      const [memberCount, org] = await Promise.all([
        prisma.advertiserMember.count({ where: { org_id: existing.org_id, removed_at: null } }),
        prisma.advertiserOrg.findUnique({ where: { id: existing.org_id } }),
      ])
      currentOrgName = org?.name ?? null

      if (invitation.makes_owner && existing.is_owner && memberCount === 1 && !(await isEmptySoloOrg(existing.org_id))) {
        // Taking over an organization ops made never costs them one they already use.
        conflict = "has_organization"
      } else if (!existing.is_owner || memberCount > 1) {
        conflict = "existing_team"
      } else if (await isUntouchedSoloOrg(existing.org_id, existing.is_owner)) {
        conflict = "empty_solo_org"
      } else {
        conflict = "solo_org_with_content"
        const impact = await getOrgDetachmentImpact(existing.org_id)
        campaignCount = impact.campaignCount
        supportCaseCount = impact.supportCaseCount
      }
    }
  }

  return NextResponse.json({
    orgName: invitation.org.name,
    roleName: invitation.makes_owner ? "Owner" : await invitationRoleName(invitation.role_id),
    inviterName: await resolveInviterLabel(invitation.invited_by_clerk_user_id),
    email: invitation.email,
    expiresAt: invitation.expires_at.toISOString(),
    conflict,
    currentOrgName,
    campaignCount,
    supportCaseCount,
    emailMismatch,
  })
}

export async function POST(req: Request, { params }: Params) {
  const auth = await requireCustomerIdentityAccess()
  if (auth.error) return auth.error

  const limited = await checkRateLimit(req, "advertiser-invite-accept", {
    limit: 20,
    windowSeconds: 600,
    identifier: auth.access.userId,
  })
  if (limited) return limited

  const rawToken = (await params).token
  if (!rawToken?.trim()) return jsonError("Missing invitation token", 400)

  // Only the "replace my current workspace" confirmation sends a body. A plain
  // accept falls back to {} and is refused below if the caller already has an
  // org — consent is never inferred from silence.
  const body = (await req.json().catch(() => ({}))) as { leaveSoleOrg?: boolean }
  const leaveSoleOrg = body.leaveSoleOrg === true

  const invitation = await loadInvitation(rawToken)
  const gate = invitationGateError(invitation)
  if (gate) return gate
  if (!invitation) return jsonError("Invitation not found", 404)

  // Checked before any membership mutation, and fails closed: an unresolvable
  // address must not let a leaked token be redeemed by whoever holds it.
  const actorEmail = await getCustomerEmail(auth.access.userId)
  if (!actorEmail || actorEmail.toLowerCase() !== invitation.email.toLowerCase()) {
    return jsonError("Sign in with the email address this invitation was sent to", 403)
  }

  const existing = await prisma.advertiserMember.findUnique({
    where: { clerk_user_id: auth.access.userId },
    include: { role: true },
  })

  let leavingOrgId: number | null = null
  if (existing && !existing.removed_at) {
    const suspended = await restrictionNow("org", existing.org_id)
    if (suspended) return restrictedResponse(new AccountRestrictedError(suspended))
    const [memberCount, currentOrg] = await Promise.all([
      prisma.advertiserMember.count({ where: { org_id: existing.org_id, removed_at: null } }),
      prisma.advertiserOrg.findUnique({ where: { id: existing.org_id } }),
    ])
    const currentOrgName = currentOrg?.name ?? "your organization"
    const isSoloOrg = existing.is_owner && memberCount === 1

    if (invitation.makes_owner && isSoloOrg && !(await isEmptySoloOrg(existing.org_id))) {
      return jsonError(`You already use "${currentOrgName}". Contact us and we'll sort out where this campaign should live.`, 409)
    }

    const blockedMessage = isSoloOrg && leaveSoleOrg ? orgDeletionBlockedMessage(await getOrgDeletionBlockers(existing.org_id)) : null
    if (blockedMessage) {
      return NextResponse.json({ error: blockedMessage, reason: "deletion_blocked" }, { status: 409 })
    } else if (isSoloOrg && leaveSoleOrg) {
      // The caller confirmed this on the preview screen, and it is re-verified
      // here in the same request. Deleting someone's org is never something
      // the server decides on its own. It happens below, with the join.
      leavingOrgId = existing.org_id
    } else if (isSoloOrg) {
      const empty = await isUntouchedSoloOrg(existing.org_id, existing.is_owner)
      const impact = empty
        ? { campaignCount: 0, supportCaseCount: 0 }
        : await getOrgDetachmentImpact(existing.org_id)
      return NextResponse.json(
        {
          error: `Accepting replaces "${currentOrgName}"`,
          reason: "solo_org_conflict",
          currentOrgName,
          // An org lazy bootstrap created for them and they never used reads
          // very differently from one holding real work — the client says which.
          soloOrgIsEmpty: empty,
          campaignCount: impact.campaignCount,
          supportCaseCount: impact.supportCaseCount,
        },
        { status: 409 },
      )
    } else {
      const guidance = existing.is_owner
        ? `You're the admin of "${currentOrgName}" (${memberCount} members) — transfer admin to someone else in Team settings before joining a different organization.`
        : `You're already part of "${currentOrgName}" (${memberCount} members) — leave it from Settings before joining a different organization.`
      return jsonError(guidance, 409)
    }
  }
  const closed = Symbol("suspended organization")
  const joined = await prisma.$transaction(async (tx) => {
    // Both organizations, before anything about either is believed: a suspension or a deletion takes the same lock.
    // Always the lower id first, so two people crossing over can't wait for each other.
    const involved = [...new Set([invitation.org_id, ...(existing ? [existing.org_id] : [])])].sort((a, b) => a - b)
    for (const id of involved) await lockOrg(tx, id)
    await assertPersonMayAct("customer", auth.access.userId, tx)
    // Joining another one is no way out of a suspension.
    if (existing && !existing.removed_at) await assertOrgMayAct(existing.org_id, tx)
    // What was decided above still has to be true: ops may have put them back, or someone joined the one they leave.
    const now = await tx.advertiserMember.findUnique({ where: { clerk_user_id: auth.access.userId } })
    if (now?.id !== existing?.id || now?.org_id !== existing?.org_id || !now?.removed_at !== !existing?.removed_at) return null
    if (leavingOrgId !== null && (await tx.advertiserMember.count({ where: { org_id: leavingOrgId, removed_at: null } })) !== 1) return null
    try {
      await assertOrgMayAct(invitation.org_id, tx)
    } catch (error) {
      if (error instanceof AccountRestrictedError) return closed
      throw error
    }
    if (invitation.makes_owner) {
      // Checked under the lock, so two people can't both take over one organization.
      const org = await tx.advertiserOrg.findUnique({ where: { id: invitation.org_id }, select: { deleted_at: true } })
      const members = await tx.advertiserMember.count({ where: { org_id: invitation.org_id, removed_at: null } })
      if (!org || org.deleted_at || members > 0) return null
    }
    // Claimed first, and only while it is still open: it may have been revoked since it was read
    // above, and a second tap waits here for the first and then finds it taken.
    const { count } = await tx.advertiserInvitation.updateMany({
      where: { id: invitation.id, token_hash: invitation.token_hash, accepted_at: null, revoked_at: null, declined_at: null },
      data: { accepted_at: new Date() },
    })
    if (count === 0) return null
    // Any link sent to another address stops working too.
    if (invitation.makes_owner) await revokeClaimLinks(tx, invitation.org_id)
    // Only once the invitation is ours: nobody may lose their workspace and then not get in.
    const unusedMedia = leavingOrgId === null ? [] : await retireOrgRows(tx, leavingOrgId)
    let row
    if (existing?.removed_at) {
      // One row per person: someone who left another organization moves to this one.
      row = await tx.advertiserMember.update({
        where: { id: existing.id },
        data: {
          org_id: invitation.org_id,
          removed_at: null,
          role_id: invitation.role_id,
          is_owner: invitation.makes_owner,
        },
        include: { role: true },
      })
    } else {
      row = await tx.advertiserMember.create({
        data: {
          org_id: invitation.org_id,
          clerk_user_id: auth.access.userId,
          role_id: invitation.role_id,
          is_owner: invitation.makes_owner,
        },
        include: { role: true },
      })
    }
    return { row, unusedMedia }
  }, { maxWait: 10_000, timeout: 20_000 }).catch((error: unknown) => {
    if (error instanceof AccountRestrictedError) return restrictedResponse(error)
    throw error
  })
  if (joined instanceof NextResponse) return joined
  // They aren't a member, so they don't hear about the suspension.
  if (joined === closed) return jsonError("This organization can't take new members right now. Ask whoever invited you.", 409)
  if (!joined) return jsonError("This invitation is no longer open. Refresh to see where it stands.", 409)
  const member = joined.row

  invalidateAdvertiserAccessCache(auth.access.userId)
  await destroyUnusedMedia(joined.unusedMedia)

  await auditFromCustomerUser(auth.access.userId, {
    action: "update",
    entity_type: "advertiser_invitation",
    entity_id: invitation.id,
    summary: `Accepted invitation to org #${invitation.org_id}`,
  })

  const org = await toOrgDto(member.org_id, auth.access.userId)

  return NextResponse.json({
    orgId: member.org_id,
    memberId: member.id,
    roleId: member.role_id,
    roleName: member.is_owner ? "Owner" : (member.role?.name ?? null),
    org,
  })
}
