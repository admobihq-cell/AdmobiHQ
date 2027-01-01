import type { IconName } from "@workspace/mobile-ui"
import { localPath, type CustomerNotificationDto } from "@workspace/ops-contracts"
import { inboxKind } from "@workspace/ops-contracts/inbox-kinds"

/** Which feed a row came from. The inbox merges two tables with different
 * lifetimes, and marking a row read has to go back to the right one. */
export type NotificationSource = "announcement" | "campaign"

export type NotificationItem = {
  id: string
  source: NotificationSource
  /** Row id within its own feed — `id` is prefixed and can't be sent to an API. */
  sourceId: number
  title: string
  body: string
  /** What it's about, e.g. "Payment". */
  label: string
  icon: IconName
  imageUrl: string | null
  /** What the picture shows. */
  imageAlt: string | null
  /** In-app destination for a tap, e.g. `/campaigns/12`. Set by the API so a
   * row and the push notification for the same event land in the same place. */
  href: string | null
  /** ISO timestamp — formatted at render so relative labels stay current. */
  createdAt: string
  read: boolean
}

export type AnnouncementDeliveryDto = {
  id: number
  title: string
  body: string
  category?: string | null
  image_url?: string | null
  image_alt?: string | null
  read_at: string | null
  created_at: string
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

export function dayDiff(iso: string, now = new Date()): number {
  return Math.round((startOfDay(now) - startOfDay(new Date(iso))) / 86_400_000)
}

/** Relative label that updates when re-rendered (minutes → hours → days). */
export function formatRelativeTime(iso: string, now = Date.now()): string {
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ""

  const diffMs = Math.max(0, now - then)
  const minutes = Math.floor(diffMs / 60_000)
  if (minutes < 1) return "Just now"
  if (minutes < 60) return `${minutes}m ago`

  const hours = Math.floor(minutes / 60)
  if (hours < 24 && dayDiff(iso, new Date(now)) <= 0) {
    return `${hours}h ago`
  }

  const days = dayDiff(iso, new Date(now))
  if (days === 1) return "Yesterday"
  if (days < 7) return `${days} days ago`
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  })
}

const ANNOUNCEMENT = { label: "Announcement", icon: "volume-2" } as const
const ANNOUNCEMENT_KINDS: Record<string, { label: string; icon: IconName }> = {
  campaign: { label: "Campaign", icon: "activity" },
  billing: { label: "Billing", icon: "credit-card" },
  promo: { label: "Promotion", icon: "gift" },
  system: { label: "System", icon: "info" },
}

export function announcementDeliveryToNotificationItem(dto: AnnouncementDeliveryDto): NotificationItem {
  return {
    id: `announcement-${dto.id}`,
    source: "announcement",
    sourceId: dto.id,
    ...(ANNOUNCEMENT_KINDS[dto.category ?? ""] ?? ANNOUNCEMENT),
    title: dto.title,
    body: dto.body,
    imageUrl: dto.image_url ?? null,
    imageAlt: dto.image_alt ?? null,
    href: null,
    createdAt: dto.created_at,
    read: Boolean(dto.read_at),
  }
}

/** Everything sent to this person: campaigns, payments, team and so on.
 * `href` comes from the API rather than being rebuilt here, so the inbox row and the notification tap for the same event agree. */
export function customerNotificationToNotificationItem(
  dto: CustomerNotificationDto,
): NotificationItem {
  const { label, icon } = inboxKind("customer", dto.type)
  return {
    id: `campaign-notification-${dto.id}`,
    source: "campaign",
    sourceId: dto.id,
    label,
    icon,
    title: dto.title,
    body: dto.body,
    imageUrl: dto.image_url ?? null,
    imageAlt: dto.image_alt ?? null,
    href: localPath(dto.href),
    createdAt: dto.created_at,
    read: Boolean(dto.read_at),
  }
}

