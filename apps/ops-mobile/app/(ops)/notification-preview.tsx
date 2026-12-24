import { Button, Card, Divided, Notice, Row, Screen, Text, type, useUi, type IconName } from "@workspace/mobile-ui"
import { useEffect, useState } from "react"

import { usePageHeader } from "@/lib/page-header"
import {
  getNotificationPermissionStatus,
  NOTIFICATION_STYLES,
  requestTestNotificationPermissions,
  sendTestNotification,
  type NotificationStyle,
  type NotificationStyleKey,
} from "@/lib/test-notifications"

const ICONS: Record<NotificationStyleKey, IconName> = {
  new_lead: "volume-2",
  driver_assigned: "truck",
  fleet_alert: "alert-triangle",
  waitlist: "mail",
}

/** Sends sample alerts to this phone, to see how each one looks. */
export default function AlertPreviewsScreen() {
  usePageHeader("Alert previews")
  const ui = useUi()
  const [granted, setGranted] = useState<boolean | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  useEffect(() => {
    void getNotificationPermissionStatus().then((result) => setGranted(result === "granted"))
  }, [])

  async function send(styles: NotificationStyle[]) {
    for (const [i, style] of styles.entries()) {
      // One at a time, or the phone stacks them into a single alert.
      if (i > 0) await new Promise((resolve) => setTimeout(resolve, 1200))
      const sent = await sendTestNotification(style)
      setGranted(sent)
      if (!sent) return setStatus("Turn on alerts for this app first.")
    }
    setStatus("Sent. Pull down from the top of your phone to see it.")
  }

  return (
    <Screen>
      <Text style={{ ...type.body, color: ui.muted }}>Tap one to send it to this phone. Nobody else gets it.</Text>
      {granted === false ? (
        <Notice
          tone="review"
          icon="bell-off"
          title="Alerts are off for this app"
          detail="Tap to turn them on"
          onPress={() => void requestTestNotificationPermissions().then(setGranted)}
        />
      ) : null}
      <Card flush>
        <Divided inset={62}>
          {NOTIFICATION_STYLES.map((style) => (
            <Row key={style.key} icon={ICONS[style.key]} title={style.label} detail={style.title} onPress={() => void send([style])} />
          ))}
        </Divided>
      </Card>
      <Button kind="secondary" icon="send" label="Send all of them" onPress={() => void send(NOTIFICATION_STYLES)} />
      {status ? (
        <Text accessibilityLiveRegion="polite" style={{ ...type.meta, color: ui.muted, textAlign: "center" }}>
          {status}
        </Text>
      ) : null}
    </Screen>
  )
}
