import { Bone, Card, DISPLAY, Skeleton, Text, radii, type as typeScale, useUi, useHideAmounts } from "@workspace/mobile-ui"
import { Children, type ReactNode } from "react"
import { Pressable, View } from "react-native"

/** One figure. Ink for the headline of a group, terracotta for money, white for the rest. */
export function StatCard({
  label,
  value,
  note,
  tone = "card",
  onPress,
}: {
  label: string
  /** `null` while loading or when there's no figure: a dash, never a made-up zero. */
  value: string | number | null
  note?: string
  tone?: "card" | "ink" | "money" | "good" | "bad"
  onPress?: () => void
}) {
  const { hide } = useHideAmounts()
  const ui = useUi()
  const { bg, fg, soft, border } = {
    card: { bg: ui.card, fg: ui.text, soft: ui.muted, border: ui.border },
    ink: { bg: ui.ink, fg: ui.onInk, soft: ui.onInk, border: ui.ink },
    money: { bg: ui.moneySoft, fg: ui.onMoneySoft, soft: ui.onMoneySoft, border: ui.moneySoft },
    good: { bg: ui.goodSoft, fg: ui.onGoodSoft, soft: ui.onGoodSoft, border: ui.goodSoft },
    bad: { bg: ui.badSoft, fg: ui.onBadSoft, soft: ui.onBadSoft, border: ui.badSoft },
  }[tone]
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={hide(`${label}: ${value ?? "not available"}${note ? `. ${note}` : ""}`)}
      style={({ pressed }) => ({ flex: 1, padding: 14, gap: 3, borderRadius: radii.card, borderWidth: 1, borderColor: border, backgroundColor: bg, opacity: pressed ? 0.85 : 1 })}
    >
      <Text style={{ ...typeScale.meta, fontWeight: "600", color: soft }}>{label}</Text>
      <Text style={{ fontFamily: DISPLAY, fontSize: typeof value === "string" && value.length > 9 ? 18 : 22, lineHeight: 28, fontWeight: "800", color: fg }} numberOfLines={1} adjustsFontSizeToFit>
        {value ?? "—"}
      </Text>
      {note ? <Text style={{ ...typeScale.meta, color: soft }}>{note}</Text> : null}
    </Pressable>
  )
}

/** Stat cards two to a row. An odd one out takes the full width. */
export function StatGrid({ children }: { children: ReactNode }) {
  const cards = Children.toArray(children)
  const rows = Array.from({ length: Math.ceil(cards.length / 2) }, (_, i) => cards.slice(i * 2, i * 2 + 2))
  return (
    <View style={{ gap: 10 }}>
      {rows.map((row, i) => (
        <View key={i} style={{ flexDirection: "row", gap: 10 }}>
          {row}
        </View>
      ))}
    </View>
  )
}

export function SkeletonStatGrid({ count = 4 }: { count?: number }) {
  return (
    <Skeleton>
      <StatGrid>
        {Array.from({ length: count }, (_, i) => (
          <Card key={i} style={{ flex: 1, gap: 9, minHeight: 96 }}>
            <Bone w="62%" h={11} />
            <Bone w="46%" h={20} />
            <Bone w="54%" h={10} />
          </Card>
        ))}
      </StatGrid>
    </Skeleton>
  )
}
