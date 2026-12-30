import { MyAlertsView } from "@/components/settings/my-alerts-view"

export const metadata = { title: "My alerts" }

/** Everyone in the console has this page; the API decides which alerts their role gets. */
export default function MyAlertsPage() {
  return <MyAlertsView />
}
