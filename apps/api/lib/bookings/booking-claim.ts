import type { Prisma } from "@prisma/client"

import { generateAdvertiserInviteToken, hashAdvertiserInviteToken } from "@/lib/advertiser/advertiser-invite-token"
import { advertiserInviteAcceptUrl } from "@/lib/email/templates/AdvertiserOrgInvite"
import { prisma } from "@/lib/prisma"

export const CLAIM_TTL_MS = 30 * 86_400_000

/**
 * The link that hands an organization ops made to its customer: an ordinary invitation that makes the
 * person its owner. Null once anyone is in it. A new link replaces the last one sent to that address.
 */
export async function mintClaimLink(orgId: number, email: string): Promise<string | null> {
  const [org, members] = await Promise.all([
    prisma.advertiserOrg.findUnique({ where: { id: orgId }, select: { deleted_at: true } }),
    prisma.advertiserMember.count({ where: { org_id: orgId, removed_at: null } }),
  ])
  if (!org || org.deleted_at || members > 0) return null
  const token = generateAdvertiserInviteToken()
  const address = email.trim().toLowerCase()
  const fresh = {
    role_id: null,
    token_hash: hashAdvertiserInviteToken(token),
    expires_at: new Date(Date.now() + CLAIM_TTL_MS),
    accepted_at: null,
    revoked_at: null,
    declined_at: null,
    invited_by_clerk_user_id: null,
    makes_owner: true,
  }
  await prisma.advertiserInvitation.upsert({
    where: { org_id_email: { org_id: orgId, email: address } },
    create: { org_id: orgId, email: address, ...fresh },
    update: fresh,
  })
  return advertiserInviteAcceptUrl(token)
}

/** After the contact's email changes, or someone claims the organization. */
export function revokeClaimLinks(db: Prisma.TransactionClient, orgId: number) {
  return db.advertiserInvitation.updateMany({
    where: { org_id: orgId, makes_owner: true, accepted_at: null, revoked_at: null },
    data: { revoked_at: new Date() },
  })
}
