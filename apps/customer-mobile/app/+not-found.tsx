import { Stack, useRouter } from "expo-router"
import { EmptyState, Screen } from "@workspace/mobile-ui"

export default function NotFoundScreen() {
  const router = useRouter()
  return (
    <Screen>
      <Stack.Screen options={{ title: "" }} />
      <EmptyState
        icon="map-pin"
        title="We can't find that page"
        detail="The link may be old, or the page has moved."
        action={{ label: "Go to Home", onPress: () => router.replace("/") }}
      />
    </Screen>
  )
}
