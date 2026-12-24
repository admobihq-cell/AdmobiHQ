import { Redirect } from "expo-router"

/** The wallet moved to its own tab; older notifications and links still point here. */
export default function OldBillingRoute() {
  return <Redirect href="/billing" />
}
