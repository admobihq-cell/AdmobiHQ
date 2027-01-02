import { Children, Fragment, useState, type ReactNode } from "react"
import { Pressable, View, type StyleProp, type ViewStyle } from "react-native"
import { lastFour } from "@workspace/ops-contracts/private-amounts"

import { Button, Icon, IconTile, type IconName } from "./controls"
import { useHideAmounts } from "./private-amounts"
import { useServiceState } from "./service-state"
import { Text } from "./text"
import { useUi } from "./theme"
import { radii, toneColors, type, type Tone } from "./tokens"

/** A white card. `flush` leaves the padding to the rows inside it. */
export function Card({ children, flush = false, style }: { children: ReactNode; flush?: boolean; style?: StyleProp<ViewStyle> }) {
  const ui = useUi()
  return (
    <View
      style={[
        {
          borderRadius: radii.card,
          borderWidth: 1,
          borderColor: ui.border,
          backgroundColor: ui.card,
          overflow: "hidden",
        },
        flush ? null : { padding: 14, gap: 10 },
        style,
      ]}
    >
      {children}
    </View>
  )
}

export function CardHeader({ title, detail, action }: { title: string; detail?: string; action?: { label: string; onPress: () => void } }) {
  const ui = useUi()
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "baseline",
        justifyContent: "space-between",
        gap: 12,
        paddingHorizontal: 14,
        paddingTop: 14,
        paddingBottom: 4,
      }}
    >
      <Text style={{ ...type.card, flexShrink: 1 }} accessibilityRole="header">
        {title}
      </Text>
      {detail ? <Text style={{ ...type.meta, color: ui.muted }}>{detail}</Text> : null}
      {action ? (
        <Pressable onPress={action.onPress} accessibilityRole="button" hitSlop={12}>
          <Text style={type.label}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

/** Icon tile, title, a line under it, then a figure or a chevron. */
export function Row({
  icon,
  tile,
  tone = "neutral",
  title,
  detail,
  detailTone,
  value,
  valueTone,
  trailing,
  onPress,
  accessibilityLabel,
}: {
  icon?: IconName
  /** Replaces the icon tile, e.g. an avatar or thumbnail. */
  tile?: ReactNode
  tone?: Tone
  title: string
  /** Words, or words with a `Text` among them that keeps its own colour. */
  detail?: ReactNode
  /** Set when the detail is a status, so it's coloured as one. */
  detailTone?: Tone
  value?: string
  valueTone?: Tone
  trailing?: ReactNode
  onPress?: () => void
  accessibilityLabel?: string
}) {
  const ui = useUi()
  const { hide } = useHideAmounts()
  const body = (
    <>
      {tile ?? (icon ? <IconTile icon={icon} tone={tone} /> : null)}
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={type.row}>{title}</Text>
        {detail ? (
          <Text
            style={{
              ...type.meta,
              color: detailTone ? toneColors(ui, detailTone).fg : ui.muted,
              fontWeight: detailTone ? "600" : "400",
            }}
          >
            {detail}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text style={{ ...type.amount, color: valueTone ? toneColors(ui, valueTone).fg : ui.text }}>{value}</Text>
      ) : null}
      {trailing ?? (onPress ? <Icon name="chevron-right" size={18} color={ui.faint} /> : null)}
    </>
  )
  const style: ViewStyle = {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 56,
  }
  if (!onPress) return <View style={style}>{body}</View>
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel && hide(accessibilityLabel)}
      style={({ pressed }) => [style, pressed ? { backgroundColor: ui.hairline } : null]}
    >
      {body}
    </Pressable>
  )
}

/** An ID, PIN or account number: the last four digits, and an eye that shows the rest. */
export function SecretRow({ label, value }: { label: string; value: string }) {
  const ui = useUi()
  const [open, setOpen] = useState(false)
  return (
    <InfoRow
      label={label}
      value={
        <>
          <Text style={{ ...type.row, textAlign: "right", flexShrink: 1 }}>{open ? value : lastFour(value)}</Text>
          <Pressable
            onPress={() => setOpen(!open)}
            accessibilityRole="button"
            accessibilityLabel={`${open ? "Hide" : "Show"} ${label}`}
            hitSlop={12}
          >
            <Icon name={open ? "eye-off" : "eye"} size={18} color={ui.muted} />
          </Pressable>
        </>
      }
    />
  )
}

/** Label on the left, value on the right. */
export function InfoRow({ label, value, tone, onPress }: { label: string; value: ReactNode; tone?: Tone; onPress?: () => void }) {
  const ui = useUi()
  const style: ViewStyle = {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 48,
  }
  const body = (
    <>
      <Text style={{ ...type.body, fontSize: 14, color: ui.muted }}>{label}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 }}>
        {typeof value === "string" ? (
          <Text style={{ ...type.row, textAlign: "right", flexShrink: 1, color: tone ? toneColors(ui, tone).fg : ui.text }}>
            {value}
          </Text>
        ) : (
          value
        )}
        {onPress ? <Icon name="chevron-right" size={16} color={ui.faint} /> : null}
      </View>
    </>
  )
  if (!onPress) return <View style={style}>{body}</View>
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [style, pressed ? { backgroundColor: ui.hairline } : null]}>
      {body}
    </Pressable>
  )
}

/** Hairlines between children, inset like the boards. */
export function Divided({ children, inset = 14 }: { children: ReactNode; inset?: number }) {
  const ui = useUi()
  const items = Children.toArray(children)
  return (
    <>
      {items.map((child, i) => (
        <Fragment key={i}>
          {i > 0 ? <View style={{ height: 1, backgroundColor: ui.hairline, marginLeft: inset }} /> : null}
          {child}
        </Fragment>
      ))}
    </>
  )
}

/** Something the person should read or act on. Tappable when it leads somewhere. */
export function Notice({
  tone = "bad",
  icon = "alert-circle",
  title,
  detail,
  onPress,
  children,
}: {
  tone?: Tone
  icon?: IconName
  title: string
  detail?: string
  onPress?: () => void
  children?: ReactNode
}) {
  const ui = useUi()
  const c = toneColors(ui, tone)
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingHorizontal: 14,
        paddingVertical: 10,
        minHeight: 56,
        borderRadius: radii.button,
        backgroundColor: c.bg,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <View
        style={{ width: 40, height: 40, borderRadius: radii.tile, backgroundColor: ui.card, alignItems: "center", justifyContent: "center" }}
      >
        <Icon name={icon} size={20} color={c.fg} />
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={{ ...type.row, fontWeight: "700", color: c.fg }}>{title}</Text>
        {detail ? <Text style={{ ...type.meta, color: c.fg }}>{detail}</Text> : null}
        {children}
      </View>
      {onPress ? <Icon name="chevron-right" size={18} color={c.fg} /> : null}
    </Pressable>
  )
}

/**
 * Something failed. With `onRetry` it was loading; without, it was something they tried to do. While our API is out a
 * failed load is one calm message, never an empty state: "No payouts yet" would be untrue.
 */
export function LoadError({
  message,
  onRetry,
  note,
  saved = false,
}: {
  message: string
  onRetry?: () => void
  /** Said during an outage too, where `message` isn't: "Your money is safe." */
  note?: string
  /** What loaded earlier is still on the screen below. */
  saved?: boolean
}) {
  const service = useServiceState()
  if (onRetry && saved) {
    return (
      <Card>
        <Row icon="clock" title="This may be out of date" detail={service === "up" ? message : [note ?? "We couldn't refresh it.", "We'll keep trying."].join(" ")} />
        <Button kind="secondary" size="medium" label="Try again" onPress={onRetry} />
      </Card>
    )
  }
  if (onRetry && service !== "up") {
    return (
      <View accessibilityLiveRegion="polite">
        <EmptyState
          icon={service === "down" ? "cloud-off" : "wifi-off"}
          title="We can't reach Admobi right now"
          detail={[note, service === "down" ? "The problem is on our side." : "Check your connection.", "We'll keep trying."].filter(Boolean).join(" ")}
          action={{ label: "Try again", onPress: onRetry }}
        />
      </View>
    )
  }
  return (
    <Card>
      <Row icon="alert-circle" tone="bad" title={onRetry ? "That didn't load" : "That didn't work"} detail={message} />
      {onRetry ? <Button kind="secondary" size="medium" label="Try again" onPress={onRetry} /> : null}
    </Card>
  )
}

export function EmptyState({ icon, title, detail, action }: { icon: IconName; title: string; detail?: string; action?: { label: string; onPress: () => void } }) {
  const ui = useUi()
  return (
    <View style={{ alignItems: "center", gap: 6, paddingHorizontal: 24, paddingVertical: 28 }}>
      <IconTile icon={icon} />
      <Text style={{ ...type.card, textAlign: "center", marginTop: 6 }}>{title}</Text>
      {detail ? <Text style={{ ...type.body, color: ui.muted, textAlign: "center" }}>{detail}</Text> : null}
      {action ? <Button size="medium" label={action.label} onPress={action.onPress} style={{ marginTop: 10 }} /> : null}
    </View>
  )
}

export function ProgressBar({ fraction, tone = "good", height = 6 }: { fraction: number; tone?: Tone; height?: number }) {
  const ui = useUi()
  const pct = Math.max(0, Math.min(1, fraction)) * 100
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: ui.track, overflow: "hidden" }}>
      <View style={{ width: `${pct}%`, height, borderRadius: height / 2, backgroundColor: toneColors(ui, tone).solid }} />
    </View>
  )
}

export type JourneyStep = { label: string; state: "done" | "current" | "todo"; tone?: Tone }

/** The four-step line every campaign walks: Draft, In review, Approved, Live. */
export function Journey({ steps, labels = true }: { steps: JourneyStep[]; labels?: boolean }) {
  const ui = useUi()
  return (
    <View
      style={{ flexDirection: "row", gap: 6 }}
      accessible
      accessibilityLabel={steps.map((s) => `${s.label}: ${s.state === "todo" ? "not yet" : s.state}`).join(", ")}
    >
      {steps.map((step) => {
        const c = toneColors(ui, step.tone ?? "neutral")
        return (
          <View key={step.label} style={{ flex: 1, gap: 8 }}>
            <View style={{ height: 6, borderRadius: 3, backgroundColor: step.state === "todo" ? ui.track : c.solid }} />
            {labels ? (
              <Text
                style={{
                  ...type.small,
                  fontWeight: step.state === "todo" ? "400" : step.state === "current" ? "700" : "600",
                  color: step.state === "todo" ? ui.muted : step.tone ? c.fg : ui.text,
                }}
              >
                {step.label}
              </Text>
            ) : null}
          </View>
        )
      })}
    </View>
  )
}
