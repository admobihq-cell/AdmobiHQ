import { Text, lightUi, radii, sayServiceDown, type as typeScale, useServiceState, useUi } from "@workspace/mobile-ui"
import * as Haptics from "expo-haptics"
import { useCallback, useEffect, useRef, useState } from "react"
import { AccessibilityInfo, ActivityIndicator, Alert, AppState, Platform, Pressable, View } from "react-native"
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated"

const HOLD_MS = 1200
/** A release that happened just before the end may still be waiting its turn, so it's let through first. */
const SETTLE_MS = 80

/**
 * Press and hold to do something that can't be taken back. Letting go, sliding off, leaving the app or
 * closing the screen before it fills does nothing, and one hold acts once. A screen reader can't hold,
 * so there a double tap asks in words instead. While our API is down it is greyed, and a press says so.
 */
export function HoldButton({
  label,
  loading = false,
  disabled = false,
  onConfirm,
}: {
  label: string
  loading?: boolean
  disabled?: boolean
  onConfirm: () => void
}) {
  const ui = useUi()
  const fill = useSharedValue(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [reader, setReader] = useState(false)
  const off = disabled || loading
  const down = useServiceState() === "down"

  // Whatever is on screen when the hold completes, not when it began.
  const latest = useRef({ off, down, onConfirm })
  useEffect(() => {
    latest.current = { off, down, onConfirm }
  })

  const cancel = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    cancelAnimation(fill)
    fill.value = withTiming(0, { duration: 160 })
  }, [fill])

  useEffect(() => {
    if (off) cancel()
  }, [off, cancel])
  useEffect(() => {
    const app = AppState.addEventListener("change", (state) => {
      if (state !== "active") cancel()
    })
    return () => {
      app.remove()
      cancel()
    }
  }, [cancel])
  useEffect(() => {
    // A browser can't tell, and always answers yes.
    if (Platform.OS === "web") return
    void AccessibilityInfo.isScreenReaderEnabled().then(setReader)
    const sub = AccessibilityInfo.addEventListener("screenReaderChanged", setReader)
    return () => sub.remove()
  }, [])

  const start = () => {
    if (off || reader || down) return
    cancel()
    if (Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    fill.value = withTiming(1, { duration: HOLD_MS, easing: Easing.linear })
    timer.current = setTimeout(() => {
      cancel()
      if (latest.current.off) return
      if (latest.current.down) return sayServiceDown()
      if (Platform.OS !== "web") void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      latest.current.onConfirm()
    }, HOLD_MS + SETTLE_MS)
  }

  const fillStyle = useAnimatedStyle(() => ({ width: `${fill.value * 100}%` }))
  return (
    <View style={{ gap: 6 }}>
      <Pressable
        onPressIn={start}
        onPressOut={cancel}
        onPress={() => {
          if (down) sayServiceDown()
          else if (reader && !off) Alert.alert(label, "This can't be undone.", [{ text: "Cancel", style: "cancel" }, { text: "Send", onPress: () => latest.current.onConfirm() }])
        }}
        disabled={off}
        accessibilityRole="button"
        accessibilityLabel={reader ? label : `Hold to ${label.charAt(0).toLowerCase()}${label.slice(1)}`}
        accessibilityState={{ disabled: off, busy: loading }}
        style={{
          minHeight: 48,
          borderRadius: radii.compact,
          backgroundColor: ui.ink,
          alignItems: "center",
          justifyContent: "center",
          paddingHorizontal: 16,
          overflow: "hidden",
          opacity: (disabled || down) && !loading ? 0.45 : 1,
        }}
      >
        <Animated.View style={[{ position: "absolute", left: 0, top: 0, bottom: 0, backgroundColor: lightUi.money }, fillStyle]} />
        {loading ? (
          <ActivityIndicator color={ui.onInk} />
        ) : (
          <Text style={{ ...typeScale.row, color: ui.onInk }}>{reader ? label : `Hold to ${label.charAt(0).toLowerCase()}${label.slice(1)}`}</Text>
        )}
      </Pressable>
      {reader ? null : (
        <Text style={{ ...typeScale.meta, color: ui.muted, textAlign: "center" }}>{loading ? "Sending. Keep the app open." : "Let go early and nothing is sent."}</Text>
      )}
    </View>
  )
}
