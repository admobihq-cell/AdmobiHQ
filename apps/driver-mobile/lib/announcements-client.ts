import { getJson, patchJson } from "@/lib/api-client"
import { DESIGN_PREVIEW, PREVIEW_ANNOUNCEMENTS } from "@/lib/design-preview"
import type { AnnouncementDeliveryDto } from "@/lib/notifications-data"

type GetToken = () => Promise<string | null>

async function authedHeaders(getToken: GetToken): Promise<Record<string, string>> {
  const token = await getToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export async function fetchDriverAnnouncements(
  getToken: GetToken,
  cursor: number | null = null,
): Promise<AnnouncementDeliveryDto[]> {
  if (DESIGN_PREVIEW) return PREVIEW_ANNOUNCEMENTS
  return getJson<AnnouncementDeliveryDto[]>(
    `/v1/driver/mobile-announcements${cursor ? `?cursor=${cursor}` : ""}`,
    await authedHeaders(getToken),
  )
}

// The read route only exports PATCH — patchJson (not postJson) matches it,
// since Next.js route handlers 405 on a method they don't export.
export async function markDriverAnnouncementsRead(getToken: GetToken): Promise<void> {
  await patchJson<{ success: true }>(
    "/v1/driver/mobile-announcements/read",
    {},
    await authedHeaders(getToken),
  )
}

export async function setDriverAnnouncementRead(getToken: GetToken, id: number, read: boolean): Promise<void> {
  await patchJson<{ success: true }>(`/v1/driver/mobile-announcements/${id}`, { read }, await authedHeaders(getToken))
}
