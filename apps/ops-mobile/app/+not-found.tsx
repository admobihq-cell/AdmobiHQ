import { EmptyState, useUi } from "@workspace/mobile-ui"
import { Stack, useRouter } from "expo-router"
import { View } from "react-native"

export default function NotFoundScreen() {
  const ui = useUi()
  const router = useRouter()
  return (
    <View style={{ flex: 1, backgroundColor: ui.ground, justifyContent: "center" }}>
      <Stack.Screen options={{ headerShown: false }} />
      <EmptyState
        icon="map-pin"
        title="We can't find that screen"
        detail="The link may be old, or the page may have moved."
        action={{ label: "Go to Overview", onPress: () => router.replace("/(ops)/dashboard") }}
      />
    </View>
  )
}
