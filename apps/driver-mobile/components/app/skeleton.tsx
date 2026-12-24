import { useEffect } from "react"
import { StyleSheet, View, type ViewStyle } from "react-native"
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated"

import { radius, spacing, useThemedStyles } from "@/lib/theme"

type SkeletonBlockProps = {
  width?: number | `${number}%`
  height?: number
  style?: ViewStyle
  borderRadius?: number
}

function SkeletonBlock({
  width = "100%",
  height = 16,
  style,
  borderRadius = radius.sm,
}: SkeletonBlockProps) {
  const styles = useThemedStyles((c) => ({
    block: {
      backgroundColor: c.muted,
    },
  }))
  const opacity = useSharedValue(0.4)

  useEffect(() => {
    opacity.value = withRepeat(withTiming(0.85, { duration: 900 }), -1, true)
  }, [opacity])

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }))

  return (
    <Animated.View
      style={[
        styles.block,
        { width, height, borderRadius },
        animatedStyle,
        style,
      ]}
    />
  )
}

/** Icon tile and two lines, the shape of most rows in the app. */
export function SkeletonListRows({ count = 6 }: { count?: number }) {
  return (
    <View style={staticStyles.list}>
      {Array.from({ length: count }).map((_, index) => (
        <View key={index} style={staticStyles.row}>
          <SkeletonBlock width={36} height={36} borderRadius={radius.md} />
          <View style={staticStyles.rowContent}>
            <SkeletonBlock width="65%" height={14} />
            <SkeletonBlock width="40%" height={12} style={staticStyles.rowGap} />
          </View>
        </View>
      ))}
    </View>
  )
}

const staticStyles = StyleSheet.create({
  list: {
    gap: 0,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  rowContent: {
    flex: 1,
  },
  rowGap: {
    marginTop: 8,
  },
})
