import {
  NOTIFICATION_SENDS,
  OPTIONAL_NOTIFICATIONS,
  preferenceForSend,
  wantsNotification,
  type AlertChannel,
  type NotificationAudience,
  type NotificationSendKind,
  type OptionalNotificationType,
} from "@workspace/ops-contracts"

import { restrictedUserIds } from "@/lib/access/restrictions"
import { prisma } from "@/lib/prisma"

/** The choice that covers this message (a kind from NOTIFICATION_SENDS or an optional type). Null: always on. */
export function preferenceFor(type: string, channel: AlertChannel): OptionalNotificationType | null {
  if (Object.hasOwn(NOTIFICATION_SENDS, type)) return preferenceForSend(type as NotificationSendKind, channel)
  return Object.hasOwn(OPTIONAL_NOTIFICATIONS, type) ? (type as OptionalNotificationType) : null
}

/** Who hasn't turned this off. Choices only: it doesn't look at restrictions. One query, none if it's always on. */
export async function optedIn(audience: NotificationAudience, userIds: string[], type: string, channel: AlertChannel): Promise<Set<string>> {
  const preference = preferenceFor(type, channel)
  if (!preference) return new Set(userIds)
  const rows = await prisma.notificationPreference.findMany({
    where: { audience, type: preference, channel, clerk_user_id: { in: userIds } },
    select: { clerk_user_id: true, enabled: true },
  })
  const choices = new Map(rows.map((row) => [row.clerk_user_id, row.enabled]))
  return new Set(userIds.filter((id) => wantsNotification(type, channel, choices.get(id))))
}

/** Who should get this by phone or email: everyone if it's always on, else those who want it and aren't restricted. */
export async function whoWants(audience: NotificationAudience, userIds: string[], type: string, channel: AlertChannel): Promise<Set<string>> {
  if (!preferenceFor(type, channel)) return new Set(userIds)
  const [wanting, restricted] = await Promise.all([optedIn(audience, userIds, type, channel), restrictedUserIds(audience)])
  return new Set([...wanting].filter((id) => !restricted.has(id)))
}

/** `whoWants` for a push that follows a saved change: if choices can't be read, nobody gets it and nothing throws. */
export async function whoWantsPush(audience: NotificationAudience, userIds: string[], type: string): Promise<string[]> {
  try {
    return [...(await whoWants(audience, userIds, type, "push"))]
  } catch (error) {
    console.error(`[notifications] Couldn't read choices, so no push for ${type}:`, error)
    return []
  }
}
