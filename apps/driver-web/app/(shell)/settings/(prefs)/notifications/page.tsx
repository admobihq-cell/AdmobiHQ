import { NotificationsSettingsView } from "@/components/settings/notifications-settings-view"
import { getPlatformFlags } from "@/lib/flags"

export const metadata = { title: "Notification settings" }

export default async function NotificationsSettingsPage() {
  return <NotificationsSettingsView flags={[...(await getPlatformFlags())]} />
}
