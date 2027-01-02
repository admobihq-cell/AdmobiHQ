import type { CustomerNotificationDto, NotificationPreferenceInput, NotificationPreferencesDto } from "@workspace/ops-contracts"

import { getJson, patchJson } from "@/lib/api-client"

/** Campaign lifecycle notifications. The announcement feed lives in
 * lib/announcements-client.ts; the two are merged into one inbox client-side
 * by lib/use-customer-inbox.ts, mirroring customer-web and the driver apps. */

type GetToken = () => Promise<string | null>

async function authedHeaders(getToken: GetToken): Promise<Record<string, string>> {
  const token = await getToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export type CustomerNotificationPage = { items: CustomerNotificationDto[]; next_cursor: number | null; unread_count: number }

export async function fetchCustomerNotifications(getToken: GetToken, cursor: number | null): Promise<CustomerNotificationPage> {
  return getJson(`/v1/customer/notifications?limit=50${cursor ? `&cursor=${cursor}` : ""}`, await authedHeaders(getToken))
}

export async function markCustomerNotificationsRead(getToken: GetToken): Promise<void> {
  await patchJson<{ success: true }>(
    "/v1/customer/notifications/read",
    {},
    await authedHeaders(getToken),
  )
}

export async function setCustomerNotificationRead(
  getToken: GetToken,
  id: number,
  read: boolean,
): Promise<void> {
  await patchJson<{ success: true }>(
    `/v1/customer/notifications/${id}`,
    { read },
    await authedHeaders(getToken),
  )
}

/** Your optional messages by phone and email. With a change, it saves that one switch first. */
export async function notificationPreferences(
  getToken: GetToken,
  change?: NotificationPreferenceInput,
): Promise<NotificationPreferencesDto> {
  const path = "/v1/customer/notification-preferences"
  const headers = await authedHeaders(getToken)
  return change ? patchJson(path, change, headers) : getJson(path, headers)
}
