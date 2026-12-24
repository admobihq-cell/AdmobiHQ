import { useIsFocused } from "@react-navigation/native"
import { StatusBar } from "expo-status-bar"

/** White clock and battery over the terracotta wallet band, only while its screen is in front. */
export function LightStatusBar() {
  return useIsFocused() ? <StatusBar style="light" /> : null
}
