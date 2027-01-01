import { toNotificationPreferences, type NotificationAudience, type NotificationPreferenceInput, type NotificationPreferencesDto } from "@workspace/ops-contracts"

import { prisma } from "@/lib/prisma"

/** One person's switches, with the defaults for the ones they never touched. */
export async function readPreferences(audience: NotificationAudience, clerkUserId: string): Promise<NotificationPreferencesDto> {
  const saved = await prisma.notificationPreference.findMany({ where: { audience, clerk_user_id: clerkUserId } })
  return { preferences: toNotificationPreferences(audience, saved) }
}

export async function savePreference(audience: NotificationAudience, clerkUserId: string, { type, channel, enabled }: NotificationPreferenceInput): Promise<void> {
  const key = { audience, clerk_user_id: clerkUserId, type, channel }
  await prisma.notificationPreference.upsert({
    where: { audience_clerk_user_id_type_channel: key },
    create: { ...key, enabled },
    update: { enabled },
  })
}
