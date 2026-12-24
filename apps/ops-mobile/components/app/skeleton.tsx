import { Bone, BoneText, Card, Screen, Skeleton, radii } from "@workspace/mobile-ui"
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

export function SkeletonBlock({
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

/** Stands in for `ListRow`: who, one or two lines about them, then a status and when. */
export function SkeletonListRows({
  count = 7,
  lead = "person",
  lines = 3,
  end = "status",
}: {
  count?: number
  lead?: "person" | "company" | "none"
  lines?: 2 | 3
  end?: "status" | "time" | "chevron" | "none"
}) {
  return (
    <Skeleton>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10, minHeight: 56 }}>
          {lead === "none" ? null : <Bone w={36} h={36} r={lead === "person" ? 18 : radii.tile} />}
          <View style={{ flex: 1, gap: 1 }}>
            <BoneText w={i % 2 ? "56%" : "72%"} />
            <BoneText w={i % 3 ? "64%" : "48%"} line={18} />
            {lines === 3 ? <BoneText w={i % 2 ? "44%" : "58%"} line={18} /> : null}
          </View>
          {end === "status" ? (
            <View style={{ alignItems: "flex-end", gap: 6 }}>
              <Bone w={68} h={22} />
              <Bone w={40} h={11} r={4} />
            </View>
          ) : null}
          {end === "time" ? <Bone w={40} h={11} r={4} /> : null}
          {end === "chevron" ? <Bone w={12} h={12} r={4} /> : null}
        </View>
      ))}
    </Skeleton>
  )
}

/** Bordered cards with a name, a line under it, a status and an input: the payout run. */
export function SkeletonPayoutCards({ count = 4 }: { count?: number }) {
  const styles = useThemedStyles((c) => ({
    card: {
      borderWidth: 1,
      borderRadius: 12,
      padding: 12,
      gap: 8,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
  }))
  return (
    <View style={staticStyles.cards} accessible accessibilityLabel="Loading">
      {Array.from({ length: count }).map((_, index) => (
        <View key={index} style={styles.card}>
          <View style={staticStyles.cardHead}>
            <View style={staticStyles.rowContent}>
              <SkeletonBlock width="52%" height={14} />
              <SkeletonBlock width="38%" height={12} style={staticStyles.lineGap} />
            </View>
            <SkeletonBlock width={64} height={20} borderRadius={999} />
          </View>
          <SkeletonBlock height={44} borderRadius={radius.md} />
        </View>
      ))}
    </View>
  )
}

/** Who wrote in, the status controls, then the conversation: a support case. */
export function SkeletonConversation() {
  const styles = useThemedStyles((c) => ({
    root: { flex: 1, backgroundColor: c.bg, padding: spacing.lg, gap: spacing.md },
  }))
  return (
    <View style={styles.root} accessible accessibilityLabel="Loading">
      <View style={staticStyles.cardHead}>
        <SkeletonBlock width={36} height={36} borderRadius={18} />
        <View style={staticStyles.rowContent}>
          <SkeletonBlock width="74%" height={12} />
          <SkeletonBlock width="36%" height={12} style={staticStyles.lineGap} />
        </View>
      </View>
      <View style={staticStyles.cardHead}>
        <SkeletonBlock width={84} height={28} borderRadius={999} />
        <SkeletonBlock width={84} height={28} borderRadius={999} />
      </View>
      <SkeletonBlock width="78%" height={84} borderRadius={14} />
      <SkeletonBlock width="66%" height={60} borderRadius={14} style={staticStyles.ours} />
      <SkeletonBlock width="54%" height={44} borderRadius={14} />
    </View>
  )
}

/** The acknowledged line, then the report, driver and actions cards: an SOS case. */
export function SkeletonIncident() {
  const styles = useThemedStyles((c) => ({
    root: { flex: 1, backgroundColor: c.bg, padding: spacing.lg, gap: spacing.md },
    card: {
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      padding: spacing.md,
      gap: spacing.sm,
    },
  }))
  return (
    <View style={styles.root} accessible accessibilityLabel="Loading">
      <SkeletonBlock height={44} borderRadius={radius.md} />
      <View style={styles.card}>
        <View style={staticStyles.cardHead}>
          <SkeletonBlock width="40%" height={18} />
          <SkeletonBlock width={64} height={22} borderRadius={999} />
          <SkeletonBlock width={56} height={22} borderRadius={999} />
        </View>
        <SkeletonBlock width="86%" height={14} />
        <SkeletonBlock width="44%" height={11} />
      </View>
      {["48%", "62%"].map((width) => (
        <View key={width} style={styles.card}>
          <SkeletonBlock width="28%" height={18} />
          <SkeletonBlock width={width as `${number}%`} height={14} />
          <View style={staticStyles.cardHead}>
            <SkeletonBlock width={148} height={36} borderRadius={radius.md} />
            <SkeletonBlock width={104} height={36} borderRadius={radius.md} />
          </View>
        </View>
      ))}
    </View>
  )
}

/** Who or what, its buttons, then cards of labelled values: `EntityDetail`. */
export function SkeletonDetailRecord({ sections = [3, 5], actions = 2 }: { sections?: number[]; actions?: number }) {
  return (
    <Screen>
      <Skeleton style={{ gap: 12 }}>
        <View style={{ flexDirection: "row", gap: 12 }}>
          <Bone w={48} h={48} r={radii.tile} />
          <View style={{ flex: 1, gap: 6 }}>
            <BoneText w="72%" line={26} />
            <Bone w={76} h={22} />
          </View>
          {Array.from({ length: actions }, (_, i) => (
            <Bone key={i} w={36} h={36} r={radii.compact} />
          ))}
        </View>
        {sections.map((fields, i) => (
          <Card key={i} flush>
            <View style={{ paddingHorizontal: 14, paddingTop: 14, paddingBottom: 6 }}>
              <BoneText w={92} />
            </View>
            {Array.from({ length: fields }, (_, j) => (
              <View key={j} style={{ paddingHorizontal: 14, paddingVertical: 10, minHeight: 56, gap: 3 }}>
                <BoneText w={64 + (j % 3) * 14} line={16} />
                <BoneText w={j % 2 ? "46%" : "62%"} />
              </View>
            ))}
          </Card>
        ))}
      </Skeleton>
    </Screen>
  )
}

/** Labelled inputs under their section names, and the save button: `EntityFormScreen`. */
export function SkeletonFormRecord() {
  return (
    <Screen
      footer={
        <Skeleton style={{ flex: 1 }}>
          <Bone h={48} r={radii.button} />
        </Skeleton>
      }
    >
      <Skeleton style={{ gap: 14 }}>
        {[3, 3].map((fields, i) => (
          <View key={i} style={{ gap: 14 }}>
            <Bone w={84} h={11} style={{ marginTop: 10 }} />
            {Array.from({ length: fields }, (_, j) => (
              <View key={j} style={{ gap: 6 }}>
                <BoneText w={84 + j * 16} line={18} />
                <Bone h={48} r={radii.button} />
              </View>
            ))}
          </View>
        ))}
      </Skeleton>
    </Screen>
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
  lineGap: {
    marginTop: 6,
  },
  cards: {
    gap: 12,
  },
  cardHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  ours: {
    alignSelf: "flex-end",
  },
  detailField: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  detailFieldValue: {
    marginTop: 8,
  },
  heroTitle: {
    marginTop: 4,
  },
  formSectionTitle: {
    marginLeft: spacing.xs,
  },
})
