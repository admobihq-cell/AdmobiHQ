import { Activity, Bell, Compass, Database, Users, UserCircle, type LucideIcon } from "lucide-react"

import type { AdvertiserPermission } from "@workspace/ops-contracts"

export type SettingsNavItem = {
  href: string
  label: string
  icon: LucideIcon
  description: string
  /** Hidden unless the caller holds it. Omitted = visible to every member. */
  permission?: AdvertiserPermission
}

export const settingsNavItems: SettingsNavItem[] = [
  {
    href: "/settings/account",
    label: "Profile & sign-in",
    icon: UserCircle,
    description: "Identity, sign-in, and sessions",
  },
  {
    href: "/settings/team",
    label: "Team",
    icon: Users,
    description: "Members, invites, and role permissions",
  },
  {
    href: "/settings/activity",
    label: "Activity",
    icon: Activity,
    description: "Campaign decisions and team changes",
    permission: "activity:read",
  },
  {
    href: "/settings/notifications",
    label: "Notifications",
    icon: Bell,
    description: "What we send to your phone and email",
  },
  {
    href: "/settings/data",
    label: "Your data",
    icon: Database,
    description: "Download your data and privacy choices",
  },
  {
    href: "/settings/tour",
    label: "Product tour",
    icon: Compass,
    description: "Replay the welcome tour or any chapter",
  },
]

export function settingsNavItemForPath(pathname: string): SettingsNavItem {
  return (
    settingsNavItems.find(
      (item) => pathname === item.href || pathname.startsWith(`${item.href}/`),
    ) ?? settingsNavItems[0]!
  )
}
