import type { AdvertiserInvitation, AdvertiserOrg, Prisma } from "@prisma/client"
import { FORMER_LABEL, orgConfirmName, type MemberRestoreInput, type OpsAdvertiserOrgDetailDto, type OpsOwnershipTransferInput } from "@workspace/ops-contracts"

import { accountHistory, auditControl, checkConfirm, ControlError, findPerson, getOrg, type Actor } from "@/lib/access/account-controls"
import { sendMemberRestored, sendOwnershipMoved } from "@/lib/access/account-messages"
import { restrictionNow } from "@/lib/access/restrictions"
import { generateAdvertiserInviteToken, hashAdvertiserInviteToken } from "@/lib/advertiser/advertiser-invite-token"
import { getAssignableRole, INVITE_TTL_MS, listAssignableRoles, resolveCustomerIdentities, resolveInviterLabel } from "@/lib/advertiser/advertiser-org"
import { CLAIM_TTL_MS } from "@/lib/bookings/booking-claim"
import { claimEmail } from "@/lib/bookings/booking-notify"
import { invalidateAdvertiserAccessCache } from "@/lib/customer/customer-auth"
import { renderTemplate } from "@/lib/email/render-template"
import { sendEmail } from "@/lib/email/send-email"
import { AdvertiserOrgInvite, advertiserInviteAcceptUrl } from "@/lib/email/templates/AdvertiserOrgInvite"
import { lockOrg } from "@/lib/payments/funding"
import { prisma } from "@/lib/prisma"
import { forgetLiveOrgId } from "@/lib/realtime"

const TX = { maxWait: 10_000, timeout: 20_000 }

async function liveOrg(id: number) {
  const org = await getOrg(id)
  if (org.deleted_at) throw new ControlError("This organization was deleted.", 409)
  return org
}

/** Their next request and live connection read the change. */
async function forgetMembership(userIds: string[]): Promise<void> {
  userIds.forEach(invalidateAdvertiserAccessCache)
  await Promise.all(userIds.map(forgetLiveOrgId))
}

/** What only admins see on an organization's page. */
export async function orgAdminDetail(org: AdvertiserOrg): Promise<Pick<OpsAdvertiserOrgDetailDto, "history" | "roles" | "removedMembers">> {
  const [history, roles, removed] = await Promise.all([
    accountHistory("org", String(org.id), org.created_at, { org_id: org.id }),
    listAssignableRoles(org.id),
    prisma.advertiserMember.findMany({
      where: { org_id: org.id, removed_at: { not: null } },
      include: { role: { select: { name: true } } },
      orderBy: { removed_at: "desc" },
      take: 100,
    }),
  ])
  const identities = await resolveCustomerIdentities(removed.map((m) => m.clerk_user_id))
  return {
    history,
    roles: roles.map(({ id, name }) => ({ id, name })),
    removedMembers: removed.flatMap((m) => {
      const identity = identities.get(m.clerk_user_id)
      // They deleted their account, so there is nobody to put back.
      if (identity?.name === FORMER_LABEL.teamMember) return []
      return [{ id: m.id, name: identity?.name ?? null, email: identity?.email ?? null, roleId: m.role_id, roleName: m.role?.name ?? null, removedAt: m.removed_at!.toISOString() }]
    }),
  }
}

export async function restoreMember(orgId: number, memberId: number, { roleId }: MemberRestoreInput, actor: Actor): Promise<void> {
  const org = await liveOrg(orgId)
  const gone = new ControlError("They aren't a removed member of this organization any more.", 409)
  const member = await prisma.advertiserMember.findFirst({ where: { id: memberId, org_id: orgId } })
  if (!member) throw new ControlError("Member not found", 404)
  if (!member.removed_at) throw gone
  const role = await getAssignableRole(orgId, roleId)
  if (!role) throw new ControlError("Unknown role", 400)
  if (!(await findPerson("customer", member.clerk_user_id))) throw new ControlError("They deleted their account, so they can't be put back.", 409)

  await prisma.$transaction(async (tx) => {
    await lockOrg(tx, orgId)
    // They may have joined another organization since, which moves this same row.
    const back = await tx.advertiserMember.updateMany({
      where: { id: memberId, org_id: orgId, removed_at: { not: null }, org: { deleted_at: null } },
      data: { removed_at: null, role_id: role.id, is_owner: false },
    })
    if (back.count === 0) throw gone
    await auditControl(tx, actor, { action: "update", entity_type: "advertiser_member", entity_id: memberId, org_id: orgId, summary: `Put member #${memberId} back in ${org.name} as ${role.name}` })
  }, TX)
  await forgetMembership([member.clerk_user_id])
  sendMemberRestored(member, org.name, role.name)
}

/** A new link in the same invitation; the old one stops working, unless the email couldn't be sent. */
export async function resendInvitation(orgId: number, invitationId: number, actor: Actor): Promise<void> {
  const org = await liveOrg(orgId)
  const open = { id: invitationId, org_id: orgId, accepted_at: null, revoked_at: null, declined_at: null }
  const invitation = await prisma.advertiserInvitation.findFirst({ where: open })
  if (!invitation) throw new ControlError("This invitation isn't waiting for an answer any more.", 409)

  const token = generateAdvertiserInviteToken()
  const token_hash = hashAdvertiserInviteToken(token)
  const ttl = Math.max(invitation.makes_owner ? CLAIM_TTL_MS : INVITE_TTL_MS, invitation.expires_at.getTime() - Date.now())
  const email = await invitationEmail(org, invitation, advertiserInviteAcceptUrl(token))
  const audit = (tx: Prisma.TransactionClient, summary: string) =>
    auditControl(tx, actor, { action: "update", entity_type: "advertiser_invitation", entity_id: invitationId, org_id: orgId, summary })
  await prisma.$transaction(async (tx) => {
    await lockOrg(tx, orgId)
    // Accepting would be refused, so the link would lead nowhere.
    if (await restrictionNow("org", orgId, tx)) throw new ControlError("This organization is suspended, so nobody can join it.", 409)
    if (invitation.makes_owner && (await tx.advertiserMember.count({ where: { org_id: orgId, removed_at: null } })) > 0) {
      throw new ControlError("Someone already uses this organization, so this link can't hand it over.", 409)
    }
    // By its old token, so of two clicks only one makes a link and sends it.
    const renewed = await tx.advertiserInvitation.updateMany({
      where: { ...open, token_hash: invitation.token_hash },
      data: { token_hash, expires_at: new Date(Date.now() + ttl) },
    })
    if (renewed.count === 0) throw new ControlError("This invitation just changed. Reload the page and try again.", 409)
    await audit(tx, `New link for the invitation to ${org.name}, for ${invitation.email}`)
  }, TX)
  const sent = await sendEmail(invitation.email, email.subject, email.html, email.options).catch(() => ({ success: false }))
  if (!sent.success) {
    const restored = await prisma.$transaction(async (tx) => {
      // Only if it is still waiting with our link: they may have been revoked or sent another meanwhile.
      const { count } = await tx.advertiserInvitation.updateMany({ where: { ...open, token_hash }, data: { token_hash: invitation.token_hash, expires_at: invitation.expires_at } })
      if (count > 0) await audit(tx, `The email to ${invitation.email} failed, so the earlier link for ${org.name} works again`)
      return count > 0
    }, TX)
    throw new ControlError(restored ? "The email couldn't be sent. The link they already have still works." : "The email couldn't be sent, and the invitation changed meanwhile. Reload the page.", 502)
  }
}

/** The words of the first one: joining a team, or taking over the organization ops made for their booking. */
async function invitationEmail(
  org: { id: number; name: string },
  invitation: AdvertiserInvitation,
  acceptUrl: string,
): Promise<{ subject: string; html: string; options?: Parameters<typeof sendEmail>[3] }> {
  const campaign = invitation.makes_owner
    ? await prisma.campaign.findFirst({
        where: { org_id: org.id, booked_by_ops_id: { not: null } },
        orderBy: { id: "desc" },
        select: { id: true, name: true },
      })
    : null
  if (campaign) return claimEmail(campaign, acceptUrl)
  return {
    subject: `You're invited to ${org.name || "an organization"} on Admobi`,
    html: await renderTemplate(AdvertiserOrgInvite, {
      orgName: org.name,
      inviterName: await resolveInviterLabel(invitation.invited_by_clerk_user_id),
      acceptUrl,
    }),
  }
}

/** Makes one member the only owner. Whoever owned it stays as a member, with the role they had or "Member". */
export async function transferOwnership(orgId: number, input: OpsOwnershipTransferInput, actor: Actor): Promise<void> {
  const org = await liveOrg(orgId)
  checkConfirm(input.confirm, [orgConfirmName(org)])
  const target = await prisma.advertiserMember.findFirst({ where: { id: input.memberId, org_id: orgId, removed_at: null } })
  if (!target) throw new ControlError("Member not found", 404)
  const person = await findPerson("customer", target.clerk_user_id)
  if (!person) throw new ControlError("They deleted their account, so they can't own this organization.", 409)
  const name = person.fullName ?? person.primaryEmailAddress?.emailAddress ?? "another member"
  const memberRole = await prisma.advertiserRole.findFirst({ where: { org_id: null, name: "Member" } })

  const { next, former } = await prisma.$transaction(async (tx) => {
    // The same lock as leaving, so the new owner can't be on their way out.
    await lockOrg(tx, orgId)
    if (await restrictionNow("customer", target.clerk_user_id, tx)) throw new ControlError("They are banned or suspended, so they can't own this organization.", 409)
    const next = await tx.advertiserMember.findFirst({ where: { id: target.id, org_id: orgId, removed_at: null } })
    if (!next) throw new ControlError("Member not found", 404)
    const former = await tx.advertiserMember.findMany({
      where: { org_id: orgId, is_owner: true, removed_at: null, id: { not: target.id } },
      include: { role: { select: { name: true } } },
    })
    if (next.is_owner && former.length === 0) throw new ControlError("They already own this organization.", 409)
    for (const owner of former) {
      await tx.advertiserMember.update({ where: { id: owner.id }, data: { is_owner: false, role_id: owner.role_id ?? memberRole?.id ?? null } })
    }
    await tx.advertiserMember.update({ where: { id: next.id }, data: { is_owner: true, role_id: null } })
    await auditControl(tx, actor, {
      action: "update",
      entity_type: "advertiser_org",
      entity_id: orgId,
      org_id: orgId,
      summary: `Moved ownership of ${org.name} to member #${next.id}`,
      metadata: { to_member_id: next.id, from_member_ids: former.map((m) => m.id) },
    })
    // The reason is for admins, like a restriction's, and everyone with the audit log reads the line above.
    await tx.accountNote.create({
      data: { subject_type: "org", subject_id: String(orgId), body: `Why ownership moved to member #${next.id}: ${input.reason}`, author_clerk_id: actor.userId, author_email: actor.email },
    })
    return { next, former }
  }, TX)

  await forgetMembership([next, ...former].map((m) => m.clerk_user_id))
  sendOwnershipMoved(org.name, { ...next, name }, former.map((m) => ({ ...m, roleName: m.role?.name ?? memberRole?.name ?? null })))
}
