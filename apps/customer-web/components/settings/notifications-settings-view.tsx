"use client"

import { useAuth } from "@clerk/nextjs"
import { Volume2 } from "lucide-react"
import { CHOICES_INTRO } from "@workspace/ops-contracts/notification-choices"

import { Card, CardContent } from "@workspace/ui/components/card"
import { NotificationChoices } from "@workspace/ui/components/notification-choices"
import { useSoundMuted } from "@workspace/ui/lib/sounds"

import { ReportRecipients } from "@/components/settings/report-recipients"
import { SettingsToggleRow } from "@/components/settings/settings-toggle-row"
import { notificationPreferences } from "@/lib/customer-notifications-client"

export function NotificationsSettingsView({ flags }: { /** Platform flags that are on. */ flags: string[] }) {
  const { getToken } = useAuth()
  const [muted, setMuted] = useSoundMuted()
  return (
    <div className="flex flex-1 flex-col gap-8">
      <section className="grid gap-4">
        <div className="space-y-2">
          <h2 className="text-lg font-semibold tracking-tight">Notifications</h2>
          <p className="max-w-2xl text-sm text-muted-foreground">{CHOICES_INTRO.customer}</p>
        </div>
        <NotificationChoices audience="customer" flags={flags} request={(change) => notificationPreferences(getToken, change)} />
      </section>

      {flags.includes("campaign_reports") ? <ReportRecipients /> : null}

      <Card className="overflow-hidden p-0 shadow-none">
        <CardContent className="p-0">
          <SettingsToggleRow
            id="live-alert-sound"
            icon={Volume2}
            label="Play a sound with live alerts"
            description="A soft tone when a campaign decision, payment or invoice arrives. Saved on this device."
            checked={!muted}
            onCheckedChange={(on) => setMuted(!on)}
          />
        </CardContent>
      </Card>
    </div>
  )
}
