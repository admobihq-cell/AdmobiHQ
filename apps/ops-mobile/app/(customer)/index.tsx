import { useAuth, useUser } from "@clerk/clerk-expo"
import { Card, EmptyState, Screen, Text, type, useUi } from "@workspace/mobile-ui"
import { View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

/** Someone signed in without a staff address. This app has nothing for them, so say so and let them out. */
export default function NotStaffScreen() {
  const ui = useUi()
  const insets = useSafeAreaInsets()
  const { signOut } = useAuth()
  const email = useUser().user?.primaryEmailAddress?.emailAddress
  return (
    <Screen header={<View style={{ height: insets.top + 24 }} />}>
      <Card>
        <EmptyState
          icon="lock"
          title="This app is for Admobi staff"
          detail="If you advertise or drive with us, use the Admobi app made for you. If you work here, sign in with your @admobihq.com address."
          action={{ label: "Sign out", onPress: () => void signOut() }}
        />
      </Card>
      {email ? <Text style={{ ...type.meta, color: ui.muted, textAlign: "center" }}>Signed in as {email}</Text> : null}
    </Screen>
  )
}
