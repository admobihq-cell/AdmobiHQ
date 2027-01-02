import { Pressable, StyleSheet } from "react-native"
import { usePathname, useRouter } from "expo-router"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { DISPLAY, EDGE, Text, TourTarget } from "@workspace/mobile-ui"

import { SOS_RED } from "@/components/sos/incident-types"
import { SirenIcon } from "@/components/sos/siren-icon"

/**
 * Where it would cover a form's button or a reply box, where nobody is signed in, or where the
 * driver is already in the SOS flow. Account and Help list SOS too, so it's never far away.
 */
const HIDDEN_PREFIXES = [
  "/sos",
  "/sign-in",
  "/sign-up",
  "/profile-setup",
  "/legal",
  "/settings/support",
  "/settings/data",
  "/settings/change-payout",
  "/search",
  "/tour",
  "/reports",
]

/** Screens with the tab bar, which the button has to clear. */
const TABS = new Set(["/", "/earnings", "/routes", "/deliveries", "/settings"])
const TAB_BAR = 72

/**
 * Global SOS button, mounted once in app/_layout.tsx so no future screen can forget it.
 *
 * Deliberately NOT behind a platform flag: reporting an accident must not depend on a toggle
 * someone can forget to turn on.
 *
 * It ONLY NAVIGATES, it never files an incident. Nothing reaches the ops queue until the driver
 * picks what happened and taps Send, so a pocket-tap costs a dismissed screen, not a false alarm.
 */
export function SosFab() {
  const router = useRouter()
  const pathname = usePathname()
  const insets = useSafeAreaInsets()
  if (HIDDEN_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return null

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Report an emergency"
      accessibilityHint="Opens the SOS form. Nothing is sent until you choose what happened."
      onPress={() => router.push("/sos")}
      // A driver reaching for this is not aiming carefully.
      hitSlop={8}
      style={({ pressed }) => ({
        position: "absolute",
        right: EDGE,
        bottom: insets.bottom + (TABS.has(pathname) ? TAB_BAR : 0) + 16,
        width: 64,
        height: 64,
        borderRadius: 32,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: SOS_RED,
        transform: [{ scale: pressed ? 0.96 : 1 }],
        boxShadow: "0 3px 10px rgba(0, 0, 0, 0.25)",
      })}
    >
      {/* Inside rather than around it: a wrapper would cut hitSlop off at its own edges. */}
      <TourTarget id="sos-button" style={StyleSheet.absoluteFill} />
      <SirenIcon width={30} color="#FFFFFF" shine={SOS_RED} />
      {/* Drawn at one size: larger phone text would push it out of the circle. */}
      <Text
        allowFontScaling={false}
        style={{ fontFamily: DISPLAY, fontSize: 14, lineHeight: 17, fontWeight: "800", color: "#FFFFFF" }}
      >
        SOS
      </Text>
    </Pressable>
  )
}
