import type { DriverNotificationDto } from "@workspace/ops-contracts"
import type { IconName } from "@workspace/mobile-ui"

export type NotificationItem = {
  id: string
  /** Which feed it came from: only account updates can be marked read one at a time. */
  source: "announcement" | "account"
  sourceId: number
  title: string
  body: string
  label: string
  icon: IconName
  imageUrl: string | null
  /** The screen that shows what it's about. */
  href: string | null
  createdAt: string
  read: boolean
}

export type AnnouncementDeliveryDto = {
  id: number
  title: string
  body: string
  category?: string | null
  image_url?: string | null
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

const CATEGORY_LABEL: Record<string, string> = { billing: "Payouts", promo: "Offer", system: "Service news" }

export function announcementToItem(dto: AnnouncementDeliveryDto): NotificationItem {
  return {
    id: `announcement-${dto.id}`,
    source: "announcement",
    sourceId: dto.id,
    title: dto.title,
    body: dto.body,
    label: CATEGORY_LABEL[dto.category ?? ""] ?? "Announcement",
    icon: "volume-2",
    imageUrl: dto.image_url ?? null,
    href: null,
    createdAt: dto.created_at,
    read: Boolean(dto.read_at),
  }
}

/** By the type's prefix, so a new kind of payout or SOS update still lands somewhere sensible. */
const ACCOUNT_KINDS: { prefix: string; label: string; icon: IconName; href: string }[] = [
  { prefix: "application_", label: "Account", icon: "shield", href: "/settings/account" },
  { prefix: "payout_", label: "Payout", icon: "credit-card", href: "/earnings" },
  { prefix: "support_", label: "Help", icon: "message-circle", href: "/settings/support" },
  { prefix: "sos_", label: "Safety", icon: "alert-triangle", href: "/sos" },
]

export function accountNotificationToItem(dto: DriverNotificationDto): NotificationItem {
  const kind = ACCOUNT_KINDS.find((k) => dto.type.startsWith(k.prefix))
  return {
    id: `account-${dto.id}`,
    source: "account",
    sourceId: dto.id,
    title: dto.title,
    body: dto.body,
    label: kind?.label ?? "Update",
    icon: kind?.icon ?? "info",
    imageUrl: null,
    href: kind?.href ?? null,
    createdAt: dto.created_at,
    read: Boolean(dto.read_at),
  }
}
