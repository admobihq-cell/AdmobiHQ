import type { NotificationPreferenceInput, NotificationPreferencesDto } from "@workspace/ops-contracts"

import { getJson, patchJson } from "@/lib/api-client"

/** Your optional messages by phone and email. With a change, it saves that one switch first. */
export async function notificationPreferences(
  getToken: () => Promise<string | null>,
  change?: NotificationPreferenceInput,
): Promise<NotificationPreferencesDto> {
  const path = "/v1/driver/notification-preferences"
  const token = await getToken()
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {}
  return change ? patchJson(path, change, headers) : getJson(path, headers)
}
