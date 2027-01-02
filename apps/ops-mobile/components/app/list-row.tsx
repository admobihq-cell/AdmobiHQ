import { Icon, Text, radii, type as typeScale, useUi, useHideAmounts } from "@workspace/mobile-ui"
import * as Haptics from "expo-haptics"
import type { ReactNode } from "react"
import { Platform, Pressable, View, type ViewStyle } from "react-native"

import { Avatar, initialsOf } from "@/components/app/header-actions"
import { StatusChip, type StatusChipVariant } from "@/components/app/status-chip"

type ListRowProps = {
  title: string
  subtitle?: string
  /** Lines the subtitle may take: a reason needs more than one. */
  subtitleLines?: number
  /** The subtitle says what went wrong. */
  subtitleBad?: boolean
  /** Words, or words with a `Text` among them that keeps its own colour. */
  meta?: ReactNode
  metaLines?: number
  /** Money, over the status. */
  amount?: string
  /** A name to take initials from. */
  initials?: string
  /** Round initials are for people; a company gets a square. */
  company?: boolean
  statusLabel?: string
  statusVariant?: StatusChipVariant
  /** "2h ago", under the status. */
  time?: string
  onPress?: () => void
  onLongPress?: () => void
  showChevron?: boolean
  rightElement?: ReactNode
  destructive?: boolean
}

const buzz = (style: Haptics.ImpactFeedbackStyle) => {
  if (Platform.OS !== "web") void Haptics.impactAsync(style)
}

/** One record in a list: who or what, a line or two about it, then its status and when. */
export function ListRow({
  title,
  subtitle,
  subtitleLines = 1,
  subtitleBad = false,
  meta,
  metaLines = 1,
  amount,
  initials,
  company = false,
  statusLabel,
  statusVariant = "muted",
  time,
  onPress,
  onLongPress,
  showChevron = !!onPress,
  rightElement,
  destructive = false,
}: ListRowProps) {
  const ui = useUi()
  const { hide, hideAll } = useHideAmounts()
  // Some lists leave the KES out to save room, and a free tool says "Free".
  const money = amount && (/^[-−+]?\d/.test(amount) ? hideAll(amount) : hide(amount))
  const line = { ...typeScale.meta, color: ui.muted }
  const content = (
    <>
      {!initials ? null : company ? <CompanyTile name={initials} /> : <Avatar initials={initialsOf(initials)} soft />}
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <Text style={{ ...typeScale.row, color: destructive ? ui.bad : ui.text }} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={subtitleBad ? { ...line, color: ui.bad } : line} numberOfLines={subtitleLines}>
            {subtitle}
          </Text>
        ) : null}
        {meta ? (
          <Text style={line} numberOfLines={metaLines}>
            {meta}
          </Text>
        ) : null}
      </View>
      {amount || statusLabel || time ? (
        <View style={{ alignItems: "flex-end", gap: 4, flexShrink: 0 }}>
          {amount ? <Text style={typeScale.amount}>{money}</Text> : null}
          {statusLabel ? (
            <View style={{ flexDirection: "row" }}>
              <StatusChip label={statusLabel} variant={statusVariant} />
            </View>
          ) : null}
          {time ? <Text style={line}>{time}</Text> : null}
        </View>
      ) : null}
      {rightElement}
      {showChevron && !rightElement ? <Icon name="chevron-right" size={18} color={ui.faint} /> : null}
    </>
  )
  const style: ViewStyle = { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10, minHeight: 56 }
  if (!onPress && !onLongPress) return <View style={style}>{content}</View>
  return (
    <Pressable
      onPress={
        onPress
          ? () => {
              buzz(Haptics.ImpactFeedbackStyle.Light)
              onPress()
            }
          : undefined
      }
      onLongPress={
        onLongPress
          ? () => {
              buzz(Haptics.ImpactFeedbackStyle.Medium)
              onLongPress()
            }
          : undefined
      }
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityHint={onLongPress ? "Hold to select" : undefined}
      accessibilityLabel={hide([title, subtitle, money, statusLabel, time].filter(Boolean).join(", "))}
      style={({ pressed }) => [style, pressed ? { backgroundColor: ui.hairline } : null]}
    >
      {content}
    </Pressable>
  )
}

export function CompanyTile({ name, size = 36 }: { name: string; size?: number }) {
  const ui = useUi()
  return (
    <View style={{ width: size, height: size, borderRadius: radii.tile, backgroundColor: ui.fill, alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      <Text style={{ ...typeScale.label, fontSize: Math.round(size * 0.36), fontWeight: "700" }}>{initialsOf(name)}</Text>
    </View>
  )
}
