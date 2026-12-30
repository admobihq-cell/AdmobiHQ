import { Activity, Bell, Boxes, Building2, CirclePause, Compass, ToggleLeft, type LucideIcon } from "lucide-react"
import type { OpsPermission, OpsRole } from "@workspace/ops-contracts"

import { canSeeNavItem } from "@/lib/navigation"

export const SETTINGS_GROUPS = ["You", "Business", "Platform", "Health"] as const

export type SettingsNavItem = {
  href: string
  label: string
  icon: LucideIcon
  group: (typeof SETTINGS_GROUPS)[number]
  /** Other words people type into ⌘K for this page. */
  keywords: string[]
  permission?: OpsPermission
  adminOnly?: boolean
}

/** Same rules as each page's own check. A page with neither rule is open to everyone in the console. */
export const settingsNavItems: SettingsNavItem[] = [
  {
    href: "/settings/alerts",
    label: "My alerts",
    icon: Bell,
    group: "You",
    keywords: ["notifications", "email", "phone", "push", "mute", "sos"],
  },
  {
    href: "/settings/tour",
    label: "Product tour",
    icon: Compass,
    group: "You",
    keywords: ["help", "guide", "replay", "onboarding"],
  },
  {
    href: "/settings/company",
    label: "Company & billing",
    icon: Building2,
    group: "Business",
    keywords: ["invoice", "quote", "kra pin", "bank", "paybill", "address", "terms", "letterhead"],
    adminOnly: true,
  },
  {
    href: "/settings/pauses",
    label: "Pause switches",
    icon: CirclePause,
    group: "Platform",
    keywords: ["stop", "kill switch", "maintenance", "emergency", "payments", "payouts", "bookings", "sign-ups"],
    permission: "flags",
  },
  {
    href: "/settings/flags",
    label: "Flags",
    icon: ToggleLeft,
    group: "Platform",
    keywords: ["feature", "platform", "deliveries", "switch"],
    permission: "flags",
  },
  {
    href: "/settings/integrations",
    label: "Integrations",
    icon: Boxes,
    group: "Platform",
    keywords: ["tools", "subscriptions", "cost", "software"],
    adminOnly: true,
  },  {
    href: "/settings/health",
    label: "Health",
    icon: Activity,
    group: "Health",
    keywords: ["status", "jobs", "cron", "uptime", "down", "paystack", "failed", "late"],
    adminOnly: true,
  },
]

export function visibleSettingsItems(role: OpsRole, permissions: readonly OpsPermission[]): SettingsNavItem[] {
  return settingsNavItems.filter((item) => canSeeNavItem(item, role, permissions))
}
