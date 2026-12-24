import { useRouter } from "expo-router"
import { Text, type, useUi } from "@workspace/mobile-ui"

export function AuthLegalLine() {
  const ui = useUi()
  const router = useRouter()
  const link = { ...type.meta, color: ui.text, fontWeight: "600", textDecorationLine: "underline" } as const
  return (
    <Text style={{ ...type.meta, color: ui.muted, textAlign: "center" }}>
      By continuing, you agree to Admobi&apos;s{" "}
      <Text style={link} accessibilityRole="link" onPress={() => router.push("/legal/terms")}>
        Terms of use
      </Text>{" "}
      and{" "}
      <Text style={link} accessibilityRole="link" onPress={() => router.push("/legal/privacy")}>
        Privacy policy
      </Text>
      .
    </Text>
  )
}
