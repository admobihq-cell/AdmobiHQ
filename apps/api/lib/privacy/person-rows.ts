import type { Prisma } from "@prisma/client"
import type { NotificationAudience } from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"

/**
 * The part of account deletion that advertisers and drivers share, to run in one transaction with the rest. What we
 * keep, and why, is in docs/shared/DATA-PROTECTION.md ("What deletion leaves behind").
 */
export function erasePersonRows(audience: NotificationAudience, clerkUserId: string): Prisma.PrismaPromise<unknown>[] {
  const mine = { audience, clerk_user_id: clerkUserId }
  const about = { subject_type: audience, subject_id: clerkUserId }
  return [
    prisma.notificationPreference.deleteMany({ where: mine }),
    // That a message went stays, because the daily jobs read it for the rest of the team. Who got it does not.
    prisma.$executeRaw`UPDATE notification_sends
      SET dedupe_key = replace(dedupe_key, ${clerkUserId}, 'deleted-' || id), clerk_user_id = NULL, error = NULL
      WHERE audience = ${audience} AND clerk_user_id = ${clerkUserId}`,
    prisma.accountNote.deleteMany({ where: about }),
    // A suspension ends by its date: nothing sets lifted_at.
    prisma.accountRestriction.deleteMany({ where: { ...about, OR: [{ lifted_at: { not: null } }, { ends_at: { lte: new Date() } }] } }),
    // A ban that stands is evidence and stays whole. The other blocks stay until they end, without our words, so nobody is
    // let back in if the sign-in account can't be deleted after this.
    prisma.accountRestriction.updateMany({ where: { ...about, kind: { not: "ban" } }, data: { reason: "They deleted their account.", public_message: null } }),
    // These lines name the person, for example "Suspended: driver Jane Doe until 2030-01-31". The retention job looks
    // for "(deleted account)".
    prisma.$executeRaw`UPDATE audit_events
      SET summary = regexp_replace(summary, '(advertiser|driver) .*?( until \\d{4}-\\d{2}-\\d{2})?$', '\\1 (deleted account)\\2')
      WHERE (entity_type = 'platform_user' AND entity_id = ${clerkUserId})
         OR (entity_type IN ('account_restriction', 'account_note') AND metadata->>'subject_type' = ${audience} AND metadata->>'subject_id' = ${clerkUserId})`,
    // What they did stays in the activity log; who they were does not.
    prisma.auditEvent.updateMany({
      where: { actor_type: audience === "driver" ? "driver_user" : "customer", actor_user_id: clerkUserId },
      data: { actor_email: null },
    }),
    ...(audience === "customer"
      ? [
          prisma.savedView.deleteMany({ where: mine }),
          prisma.orgReportRecipient.deleteMany({ where: { clerk_user_id: clerkUserId } }),
          // An answer stays with the campaign, without who gave it.
          prisma.campaignFeedback.deleteMany({ where: { recipient_key: clerkUserId, submitted_at: null } }),
          prisma.$executeRaw`UPDATE campaign_feedback SET recipient_key = 'deleted-' || id WHERE recipient_key = ${clerkUserId}`,
        ]
      : []),
  ]
}
