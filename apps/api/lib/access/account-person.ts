import { isAdmobiEmail, orgDisplayName, SUBJECT_OF_USER_TYPE, type AccountPersonDto, type PlatformUserType } from "@workspace/ops-contracts"

import { accountHistory, emailHash, getPerson, personEmail, phoneHashes, restrictionKinds } from "@/lib/access/account-controls"
import { bannedUserIds } from "@/lib/access/restrictions"
import { customerClerkClient } from "@/lib/customer/customer-clerk"
import { driverClerkClient } from "@/lib/driver/driver-clerk"
import { toPlatformUserDto } from "@/lib/platform-users"
import { prisma } from "@/lib/prisma"

/** One person's page in ops. */
export async function accountPerson(type: PlatformUserType, id: string): Promise<AccountPersonDto> {
  const subject = SUBJECT_OF_USER_TYPE[type] as "customer" | "driver"
  const user = await getPerson(subject, id)
  const email = personEmail(user)
  const [member, profile, kinds, otherAccount, repeatSignup] = await Promise.all([
    subject === "customer" ? prisma.advertiserMember.findUnique({ where: { clerk_user_id: id }, include: { org: true, role: { select: { name: true } } } }) : null,
    subject === "driver" ? prisma.driverProfile.findUnique({ where: { clerk_user_id: id }, select: { id: true, status: true, city: true } }) : null,
    restrictionKinds(subject, [id]),
    findOtherAccount(type, email),
    phoneHashes(subject, user).then((phones) => findRepeatSignup(subject, id, emailHash(email), phones)),
  ])
  const org = member && !member.removed_at ? member.org : null
  const history = await accountHistory(subject, id, new Date(user.createdAt), {
    OR: [
      { actor_user_id: id, actor_type: subject === "driver" ? "driver_user" : "customer" },
      { entity_type: "platform_user", entity_id: id },
      ...(member ? [{ entity_type: "advertiser_member", entity_id: String(member.id) }] : []),
      ...(profile ? [{ entity_type: "driver_profile", entity_id: String(profile.id) }] : []),
    ],
  })
  return {
    ...history,
    user: { ...toPlatformUserDto(user, org ? orgDisplayName(org) : null), restriction: kinds.get(id) ?? null },
    org: org && member
      ? { id: org.id, name: orgDisplayName(org), roleName: member.is_owner ? "Owner" : (member.role?.name ?? null), isOwner: member.is_owner, soleOwner: member.is_owner && !(await hasAnotherOwner(org.id, id)) }
      : null,
    driver: profile ? { profileId: profile.id, status: profile.status, city: profile.city } : null,
    otherAccount,
    repeatSignup,
    isStaffEmail: isAdmobiEmail(email),
  }
}

/** Another owner who is banned can't run it either. */
async function hasAnotherOwner(orgId: number, userId: string): Promise<boolean> {
  const others = await prisma.advertiserMember.findMany({
    where: { org_id: orgId, is_owner: true, removed_at: null, clerk_user_id: { not: userId } },
    select: { clerk_user_id: true },
  })
  const ids = others.map((o) => o.clerk_user_id)
  const banned = await bannedUserIds(ids)
  return ids.some((id) => !banned.has(id))
}

/** Extra information only, so a failed lookup leaves it out instead of failing the page. */
async function findOtherAccount(type: PlatformUserType, email: string | null): Promise<AccountPersonDto["otherAccount"]> {
  if (!email) return null
  const other = type === "drivers" ? "customers" : "drivers"
  try {
    const { data } = await (other === "drivers" ? driverClerkClient : customerClerkClient).users.getUserList({ emailAddress: [email], limit: 1 })
    return data[0] ? { type: other, id: data[0].id } : null
  } catch (error) {
    console.error("[account-person] couldn't look for the other account:", error)
    return null
  }
}

async function findRepeatSignup(subject: "customer" | "driver", id: string, email: string | null, phones: string[]): Promise<AccountPersonDto["repeatSignup"]> {
  const same = [...(email ? [{ email_hash: email }] : []), ...(phones.length > 0 ? [{ phone_hash: { in: phones } }] : [])]
  if (same.length === 0) return null
  const ban = await prisma.accountRestriction.findFirst({
    where: { kind: "ban", lifted_at: null, AND: [{ OR: same }, { NOT: { subject_type: subject, subject_id: id } }] },
    orderBy: { created_at: "desc" },
    select: { subject_type: true, subject_id: true, email_hash: true, created_at: true },
  })
  if (!ban) return null
  return {
    matched: email && ban.email_hash === email ? "email" : "phone",
    bannedAt: ban.created_at.toISOString(),
    account: { type: ban.subject_type === "driver" ? "drivers" : "customers", id: ban.subject_id },
  }
}
