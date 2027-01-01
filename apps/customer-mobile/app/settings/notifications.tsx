import { useCallback, useEffect, useState } from "react"
import { AppState, Linking } from "react-native"
import { Button, Notice, NotificationChoices, Screen, TourTarget } from "@workspace/mobile-ui"

import { ReportRecipients } from "@/components/settings/report-recipients"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { notificationPreferences } from "@/lib/customer-notifications-client"
import { usePlatformFlags } from "@/lib/flags"
import { isNotificationsSupported } from "@/lib/notifications-core"
import {
  NOTIFICATION_STYLES,
  getNotificationPermissionStatus,
  requestTestNotificationPermissions,
  sendTestNotification,
} from "@/lib/test-notifications"

export default function NotificationSettingsScreen() {
  const getToken = useTokenGetter()
  const flags = usePlatformFlags()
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

      <NotificationChoices
        audience="customer"
        isOn={(flag) => flags?.[flag] ?? false}
        request={(change) => notificationPreferences(getToken, change)}
      />
      <ReportRecipients />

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
