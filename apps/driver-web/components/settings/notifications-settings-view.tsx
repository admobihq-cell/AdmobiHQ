"use client"

import { useAuth } from "@clerk/nextjs"
import { CHOICES_INTRO } from "@workspace/ops-contracts/notification-choices"

import { NotificationChoices } from "@workspace/ui/components/notification-choices"

import { notificationPreferences } from "@/lib/driver-notifications-client"

export function NotificationsSettingsView({ flags }: { /** Platform flags that are on. */ flags: string[] }) {
  const { getToken } = useAuth()
  return (
    <div className="flex flex-1 flex-col gap-6">
      <div className="space-y-2">
        <h2 className="text-lg font-semibold tracking-tight">Notifications</h2>
        <p className="max-w-2xl text-sm text-muted-foreground">{CHOICES_INTRO.driver}</p>
      </div>
      <NotificationChoices audience="driver" flags={flags} request={(change) => notificationPreferences(getToken, change)} />
    </div>
  )
}
