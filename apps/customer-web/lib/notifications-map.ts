import type {
  NotificationFeedItem,
  NotificationTone,
} from "@workspace/ui/lib/notifications"

import { localPath, type CustomerNotificationDto } from "@workspace/ops-contracts"
import { inboxKind } from "@workspace/ops-contracts/inbox-kinds"

import type { CustomerAnnouncementDto } from "@/lib/announcements-client"

const CATEGORY_LABELS: Record<string, string> = {
  announcement: "Announcement",
  campaign: "Campaign",
  billing: "Billing",
  promo: "Promotion",
  system: "System",
}

const CATEGORY_TONES: Record<string, NotificationTone> = {
  announcement: "neutral",
  campaign: "info",
  billing: "warning",
  promo: "success",
  system: "info",
}

export function announcementToFeedItem(
  announcement: CustomerAnnouncementDto,
): NotificationFeedItem {
  return {
    id: `announcement:${announcement.id}`,
    title: announcement.title,
    body: announcement.body,
    category: CATEGORY_LABELS[announcement.category] ?? "Announcement",
    tone: CATEGORY_TONES[announcement.category] ?? "neutral",
    imageUrl: announcement.image_url,
    imageAlt: announcement.image_alt,
    createdAt: announcement.created_at,
    readAt: announcement.read_at,
  }
}

/** Everything sent to this person: campaigns, payments, team and so on. `href` comes from the API rather than being
 * derived here, so the web row and the Expo notification tap land in the same
 * place. */
export function campaignNotificationToFeedItem(
  notification: CustomerNotificationDto,
): NotificationFeedItem {
  const { label, tone } = inboxKind("customer", notification.type)
  return {
    id: `campaign-notification:${notification.id}`,
    title: notification.title,
    body: notification.body,
    category: label,
    tone,
    href: localPath(notification.href) ?? undefined,
    imageUrl: notification.image_url,
    imageAlt: notification.image_alt,
    createdAt: notification.created_at,
    readAt: notification.read_at,
  }
}

export type FeedSource = "announcement" | "campaign-notification"

/** `announcement:42` / `campaign-notification:42` → source + id. Returns null
 * for any other shape. */
export function parseFeedId(feedId: string): { source: FeedSource; id: number } | null {
  const [source, raw] = feedId.split(":")
  const id = Number(raw)
  if ((source === "announcement" || source === "campaign-notification") && Number.isFinite(id)) {
    return { source, id }
  }
  return null
}

/** `announcement:42` → `42`. Returns null for any other id shape. */
export function announcementIdFromFeedItem(feedId: string): number | null {
  const parsed = parseFeedId(feedId)
  return parsed?.source === "announcement" ? parsed.id : null
}
