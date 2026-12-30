"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import type { OpsPermission, OpsRole } from "@workspace/ops-contracts"

import { cn } from "@workspace/ui/lib/utils"

import { isNavItemActive } from "@/lib/navigation"
import { SETTINGS_GROUPS, visibleSettingsItems } from "@/lib/settings-navigation"

export function SettingsNav({ role, permissions }: { role: OpsRole; permissions: OpsPermission[] }) {
  const pathname = usePathname()
  const items = visibleSettingsItems(role, permissions)

  return (
    <nav
      aria-label="Settings"
      className="flex gap-1 overflow-x-auto pb-2 lg:sticky lg:top-6 lg:max-h-[calc(100svh-3rem)] lg:w-56 lg:shrink-0 lg:flex-col lg:gap-5 lg:overflow-y-auto lg:pb-0"
    >
      {SETTINGS_GROUPS.map((group) => {
        const groupItems = items.filter((item) => item.group === group)
        if (groupItems.length === 0) return null
        return (
          <div key={group} role="group" aria-label={group} className="flex shrink-0 gap-1 lg:flex-col">
            <p aria-hidden className="hidden px-3 pb-1 text-xs font-medium text-muted-foreground lg:block">
              {group}
            </p>
            {groupItems.map((item) => {
              const active = isNavItemActive(pathname, item.href)
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors hover:bg-muted/60",
                    active ? "bg-primary/10 font-medium text-primary" : "text-foreground/80",
                  )}
                >
                  <item.icon className="size-4 shrink-0" aria-hidden />
                  {item.label}
                </Link>
              )
            })}
          </div>
        )
      })}
    </nav>
  )
}
