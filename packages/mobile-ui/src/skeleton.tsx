import { useEffect, type ReactNode } from "react"
import { View, type StyleProp, type ViewStyle } from "react-native"
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from "react-native-reanimated"

import { Card, Divided } from "./surfaces"
import { useUi, useUiContext } from "./theme"
import { GAP, radii } from "./tokens"

/**
 * Placeholders for content that's loading. Each takes its sizes from the component it stands in for
 * (Row, InfoRow, Chip, Field…), so nothing jumps when the real thing arrives. Change them together.
 */

/** Fades its bones in and out together, and tells a screen reader once that this part is loading. */
export function Skeleton({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const still = useReducedMotion()
  const opacity = useSharedValue(1)
  useEffect(() => {
    if (!still) opacity.value = withRepeat(withTiming(0.45, { duration: 900 }), -1, true)
  }, [opacity, still])
  const pulse = useAnimatedStyle(() => ({ opacity: opacity.value }))
  return (
    <Animated.View accessible accessibilityRole="progressbar" accessibilityLabel="Loading" style={[style, pulse]}>
      {children}
    </Animated.View>
  )
}

export type BoneWidth = number | "auto" | `${number}%`

export function Bone({ w = "100%", h, r = radii.pill, style }: { w?: BoneWidth; h: number; r?: number; style?: StyleProp<ViewStyle> }) {
  const ui = useUi()
  return <View style={[{ width: w, height: h, borderRadius: r, backgroundColor: ui.track }, style]} />
}

/** A line of text: the bar is the height of the letters, inside the full height of the line. */
export function BoneText({ w, line = 20, style }: { w: BoneWidth; line?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ width: w, height: line, justifyContent: "center" }, style]}>
      <Bone h={Math.round(line * 0.6)} r={4} />
    </View>
  )
}

const TITLES = ["58%", "44%", "66%", "50%"] as const
const DETAILS = ["36%", "48%", "30%", "42%"] as const
const pick = <T,>(from: readonly T[], i: number) => from[i % from.length]!
const times = (count: number) => Array.from({ length: count }, (_, i) => i)

/** Stands in for `Row`: the tile, title and detail, then whatever sits at the end. */
export function SkeletonRows({
  count = 4,
  lead = "tile",
  detail = true,
  end,
}: {
  count?: number
  /** "person" is a round avatar, "dot" the unread mark. */
  lead?: "tile" | "person" | "dot" | "none"
  detail?: boolean
  end?: "amount" | "button" | "time"
}) {
  const tile = useUiContext().compact ? 36 : 40
  return (
    <Skeleton>
      {times(count).map((i) => (
        <View
          key={i}
          style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10, minHeight: 56 }}
        >
          {lead === "none" ? null : lead === "dot" ? (
            <Bone w={8} h={8} r={4} />
          ) : (
            <Bone w={tile} h={tile} r={lead === "person" ? tile / 2 : radii.tile} />
          )}
          <View style={{ flex: 1, gap: 1 }}>
            <BoneText w={pick(TITLES, i)} />
            {detail ? <BoneText w={pick(DETAILS, i)} line={18} /> : null}
          </View>
          {end === "amount" ? <Bone w={56} h={13} r={4} /> : null}
          {end === "time" ? <Bone w={44} h={11} r={4} /> : null}
          {end === "button" ? <Bone w={86} h={44} r={radii.button} /> : null}
        </View>
      ))}
    </Skeleton>
  )
}

/** Stands in for `InfoRow`: a label on the left and its value on the right. */
export function SkeletonInfoRows({ count = 3 }: { count?: number }) {
  return (
    <Skeleton>
      <Divided>
        {times(count).map((i) => (
          <View
            key={i}
            style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, minHeight: 48 }}
          >
            <Bone w={72 + (i % 3) * 14} h={11} r={4} />
            <Bone w={128 - (i % 3) * 22} h={12} r={4} />
          </View>
        ))}
      </Divided>
    </Skeleton>
  )
}

/** Stands in for the notification rows: a bare icon, the title, and two lines of text. */
export function SkeletonNotifications({ count = 6 }: { count?: number }) {
  return (
    <Skeleton>
      <Divided inset={46}>
        {times(count).map((i) => (
          <View key={i} style={{ flexDirection: "row", gap: 12, padding: 14 }}>
            <Bone w={20} h={20} />
            <View style={{ flex: 1, gap: 3 }}>
              <BoneText w={pick(TITLES, i)} />
              <BoneText w="88%" line={18} />
              <BoneText w={pick(DETAILS, i)} line={16} />
            </View>
          </View>
        ))}
      </Divided>
    </Skeleton>
  )
}

/** Stands in for a list of support requests: the subject, then its status pill and date. */
export function SkeletonRequests({ count = 3 }: { count?: number }) {
  return (
    <Skeleton>
      <Divided>
        {times(count).map((i) => (
          <View key={i} style={{ padding: 14, gap: 4 }}>
            <BoneText w={pick(TITLES, i)} />
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Bone w={74} h={26} />
              <Bone w={52} h={11} r={4} />
            </View>
          </View>
        ))}
      </Divided>
    </Skeleton>
  )
}

/** Stands in for a conversation: bubbles on both sides. */
export function SkeletonThread() {
  return (
    <Skeleton style={{ gap: GAP }}>
      <Bone w="62%" h={66} r={radii.card} style={{ alignSelf: "flex-end" }} />
      <Bone w="78%" h={88} r={radii.card} />
      <Bone w="46%" h={44} r={radii.card} style={{ alignSelf: "flex-end" }} />
    </Skeleton>
  )
}

/** Stands in for `Field`s: a label over an input. */
export function SkeletonFields({ count = 2 }: { count?: number }) {
  return (
    <Skeleton style={{ gap: 16 }}>
      {times(count).map((i) => (
        <View key={i} style={{ gap: 8 }}>
          <BoneText w={pick([96, 72, 118], i)} line={19} />
          <Bone h={56} r={radii.button} />
        </View>
      ))}
    </Skeleton>
  )
}

/** Stands in for a row of `Chip`s. */
export function SkeletonChips({ widths = [64, 78, 96] }: { widths?: number[] }) {
  return (
    <Skeleton style={{ flexDirection: "row", gap: 8 }}>
      {widths.map((w, i) => (
        <Bone key={i} w={w} h={40} r={radii.tile} />
      ))}
    </Skeleton>
  )
}

/** Stands in for the two-to-a-row figures on reports. */
export function SkeletonStats({ count = 6 }: { count?: number }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: GAP }}>
      {times(count).map((i) => (
        <Card key={i} style={{ flexGrow: 1, flexBasis: "46%" }}>
          <Skeleton style={{ gap: 4 }}>
            <BoneText w="62%" line={18} />
            <BoneText w="48%" line={26} />
            <BoneText w="80%" line={18} />
          </Skeleton>
        </Card>
      ))}
    </View>
  )
}

/** Stands in for labelled bars: a name and its figure over a thin bar. Sits inside a padded card. */
export function SkeletonBars({ count = 3 }: { count?: number }) {
  return (
    <Skeleton style={{ gap: GAP }}>
      {times(count).map((i) => (
        <View key={i} style={{ gap: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <BoneText w={pick(DETAILS, i)} />
            <Bone w={56} h={12} r={4} />
          </View>
          <Bone w={pick(["100%", "74%", "52%"] as const, i)} h={6} r={3} />
        </View>
      ))}
    </Skeleton>
  )
}

/** Stands in for `BigAmount`, on the terracotta band or off it. */
export function SkeletonAmount({ onMoney = false }: { onMoney?: boolean }) {
  return (
    <Skeleton style={{ height: 58, alignItems: "center", justifyContent: "center" }}>
      <Bone w={210} h={40} r={8} style={onMoney ? { backgroundColor: "rgba(255, 255, 255, 0.24)" } : null} />
    </Skeleton>
  )
}

/** Stands in for a bar chart, one bar a month. */
export function SkeletonChart({ height = 150, bars = 8 }: { height?: number; bars?: number }) {
  return (
    <Skeleton style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, height }}>
      {times(bars).map((i) => (
        <Bone key={i} w="auto" h={Math.round(height * pick([0.45, 0.6, 0.5, 0.8, 0.65, 0.72, 0.9, 0.7], i))} style={{ flex: 1 }} />
      ))}
    </Skeleton>
  )
}
