import { useCallback, useEffect, useState } from "react"
import { AppState, Linking } from "react-native"
import { Button, Card, CardHeader, Divided, Notice, Row, Screen, TourTarget } from "@workspace/mobile-ui"

import { isNotificationsSupported } from "@/lib/notifications-core"
import {
  NOTIFICATION_STYLES,
  getNotificationPermissionStatus,
  requestTestNotificationPermissions,
  sendTestNotification,
} from "@/lib/test-notifications"

export default function NotificationSettingsScreen() {
  const [on, setOn] = useState<boolean | null>(null)
  const [sent, setSent] = useState(false)

  const check = useCallback(() => {
    void getNotificationPermissionStatus().then((status) => setOn(status === "granted"))
  }, [])
  // They may come back from the phone's settings having changed it.
  useEffect(() => {
    check()
    const sub = AppState.addEventListener("change", (state) => state === "active" && check())
    return () => sub.remove()
  }, [check])

  async function turnOn() {
    const answer = await requestTestNotificationPermissions()
    if (answer === "granted") setOn(true)
    else if (answer === "blocked") await Linking.openSettings()
  }

  return (
    <Screen>
      <TourTarget id="notifications-status">
        {on === null ? null : on ? (
          <Notice tone="good" icon="bell" title="Notifications are on" detail="We'll alert you on this phone." />
        ) : (
          <Notice
            tone="review"
            icon="bell-off"
            title="Notifications are off"
            detail={
              isNotificationsSupported()
                ? "Turn them on to hear about approvals and payments as they happen."
                : "They only work in the phone app."
            }
          />
        )}
      </TourTarget>
      {on === false && isNotificationsSupported() ? <Button label="Turn on notifications" onPress={() => void turnOn()} /> : null}

      <Card flush>
        <CardHeader title="What we send" />
        <Divided inset={66}>
          <Row icon="check-circle" title="Campaign decisions" detail="Approved, sent back for changes, or live" />
          <Row icon="credit-card" title="Payments and invoices" detail="Money added to your wallet, refunds and new invoices" />
          <Row icon="message-circle" title="Support replies" detail="When our team answers you" />
          <Row icon="volume-2" title="News from Admobi" detail="Announcements that affect your campaigns" />
        </Divided>
      </Card>

      {on ? (
        <>
          <Button
            kind="secondary"
            label={sent ? "Sent. Check your notifications" : "Send me a test"}
            onPress={() => void sendTestNotification(NOTIFICATION_STYLES[0]!).then((ok) => setSent(ok))}
          />
          <Button kind="text" label="Open phone settings" onPress={() => void Linking.openSettings()} />
        </>
      ) : null}
    </Screen>
  )
}
