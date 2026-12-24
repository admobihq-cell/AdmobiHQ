import { DeltaPill, type DeltaGood } from "@workspace/mobile-charts"
import { useState, type ReactNode } from "react"
import { View } from "react-native"
import { Button, Card, Divided, GAP, InfoRow, Row, Sheet, Text, radii, type, useUi } from "@workspace/mobile-ui"
import {
  MEASUREMENT_LEVELS,
  MEASUREMENT_LEVEL_LABELS,
  type CreativeRotationRowDto,
  type DailyPoint,
  type DateRangeKey,
  type Delta,
  type MeasurementLevel,
} from "@workspace/ops-contracts"
import {
  ESTIMATE_NOTES,
  MEASUREMENT_MEANING,
  NO_DELIVERY_MESSAGE,
  compactOrDash,
  pacingBars,
  percentOrDash,
} from "@workspace/ops-contracts/report-format"
import { pct, shortDay } from "@workspace/ops-contracts/report-takeaways"
import { StackedBars } from "@workspace/mobile-charts"

import { useChartPalette } from "@/lib/chart-palette"

export const RANGES: { value: DateRangeKey; label: string }[] = [
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "all", label: "All time" },
]

export const count = (value: unknown) => Number(value ?? 0).toLocaleString("en-KE")

/** One question answered: the title, the answer in a sentence, then the chart behind it. */
export function Panel({
  title,
  description,
  takeaway,
  empty,
  flush = false,
  children,
}: {
  title: string
  description?: string
  takeaway?: string
  /** Why there's nothing to draw. Shown instead of the chart. */
  empty?: string | false
  /** For rows, which bring their own side padding. */
  flush?: boolean
  children?: ReactNode
}) {
  const ui = useUi()
  const list = flush && !empty
  return (
    <Card flush={list}>
      <View style={{ gap: 3, ...(list ? { padding: 14, paddingBottom: 4 } : null) }}>
        <Text style={type.card} accessibilityRole="header">
          {title}
        </Text>
        {description ? <Text style={{ ...type.meta, color: ui.muted }}>{description}</Text> : null}
      </View>
      {empty ? (
        <Text style={{ ...type.body, color: ui.muted }}>{empty}</Text>
      ) : (
        <>
          {takeaway ? <Text style={{ ...type.body, fontWeight: "600" }}>{takeaway}</Text> : null}
          {children}
        </>
      )}
    </Card>
  )
}

export type Stat = { label: string; value: string; note?: string; delta?: Delta | null; good?: DeltaGood }

/** Figures two to a row. */
export function Stats({ items }: { items: Stat[] }) {
  const ui = useUi()
  const palette = useChartPalette()
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: GAP }}>
      {items.map((item) => (
        <Card key={item.label} style={{ flexGrow: 1, flexBasis: "46%", gap: 4 }}>
          <Text style={{ ...type.meta, color: ui.muted }}>{item.label}</Text>
          <Text style={type.section} numberOfLines={1} adjustsFontSizeToFit>
            {item.value}
          </Text>
          {item.delta ? <DeltaPill delta={item.delta} good={item.good ?? "up"} palette={palette} /> : null}
          {item.note ? <Text style={{ ...type.meta, color: ui.muted }}>{item.note}</Text> : null}
        </Card>
      ))}
    </View>
  )
}

/** How sure the numbers are. Opens the explanation. */
export function MeasurementRow({ level }: { level: MeasurementLevel }) {
  const ui = useUi()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Card flush>
        <Row icon="info" title={MEASUREMENT_LEVEL_LABELS[level]} detail="How we measure this" onPress={() => setOpen(true)} />
      </Card>
      <Sheet visible={open} onClose={() => setOpen(false)} title="How we estimate">
        <Text style={{ ...type.body, color: ui.muted }}>
          This page shows {MEASUREMENT_LEVEL_LABELS[level].toLowerCase()}. It never claims more than the data behind it.
        </Text>
        {MEASUREMENT_LEVELS.map((l) => (
          <View
            key={l}
            style={{ gap: 2, padding: 12, borderRadius: radii.tile, backgroundColor: l === level ? ui.fill : undefined }}
          >
            <Text style={type.row}>
              {MEASUREMENT_LEVEL_LABELS[l]}
              {l === level ? " · shown now" : ""}
            </Text>
            <Text style={{ ...type.body, color: ui.muted }}>{MEASUREMENT_MEANING[l]}</Text>
          </View>
        ))}
        {ESTIMATE_NOTES.map((note) => (
          <View key={note.title} style={{ gap: 2, paddingHorizontal: 12 }}>
            <Text style={type.row}>{note.title}</Text>
            <Text style={{ ...type.body, color: ui.muted }}>{note.body}</Text>
          </View>
        ))}
      </Sheet>
    </>
  )
}

export function PacingPanel({
  pacing,
  hasRows,
}: {
  pacing: { delivered: number; remaining: number; rate: number | null; days: DailyPoint[] }
  hasRows: boolean
}) {
  const palette = useChartPalette()
  const bars = pacingBars(pacing.days)
  return (
    <Panel
      title="Delivery pacing"
      description="Percent of scheduled plays that ran"
      empty={!hasRows && NO_DELIVERY_MESSAGE}
      takeaway={
        pacing.rate === null
          ? undefined
          : `${pct(pacing.rate)} of scheduled plays have run${pacing.remaining > 0 ? `; ${count(pacing.remaining)} are still to play` : ""}.`
      }
    >
      <StackedBars
        bars={bars.map((b) => ({ label: b.period, segments: [{ key: "percent", value: b.percent ?? 0 }] }))}
        keys={[{ key: "percent", label: "Delivered, % of schedule" }]}
        format={(v) => `${Math.round(v)}%`}
        palette={palette}
        accessibilityLabel={`Delivery pacing, ${percentOrDash(pacing.rate)} overall`}
      />
    </Panel>
  )
}

export function CreativesPanel({ rows }: { rows: CreativeRotationRowDto[] }) {
  return (
    <Panel
      flush
      title="Artwork"
      description="How plays were shared between your files"
      empty={rows.length === 0 && "Plays for each file appear here once your campaigns are reporting."}
    >
      <Divided>
        {rows.map((r) => (
          <Row
            key={r.name}
            title={r.name}
            detail={`${count(r.plays)} plays${r.impressionsLikely === null ? "" : ` · est. ${compactOrDash(r.impressionsLikely)} impressions`}`}
            value={r.share === null ? undefined : pct(r.share)}
          />
        ))}
      </Divided>
    </Panel>
  )
}

/** The same rows as the proof-of-play PDF, newest first, without days that had nothing booked. */
export function DailyLogPanel({ days }: { days: DailyPoint[] }) {
  const [shown, setShown] = useState(7)
  const log = days.filter((d) => Number(d.scheduled) > 0 || Number(d.delivered) > 0).reverse()
  return (
    <Panel flush title="Daily log" description="Plays that ran out of plays booked" empty={log.length === 0 && NO_DELIVERY_MESSAGE}>
      <Divided>
        {log.slice(0, shown).map((d) => (
          <InfoRow
            key={d.day}
            label={shortDay(d.day)}
            value={[
              `${count(d.delivered)} of ${count(d.scheduled)}`,
              Number(d.missed) > 0 ? `${count(d.missed)} missed` : null,
              Number(d.over) > 0 ? `${count(d.over)} extra` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          />
        ))}
      </Divided>
      {log.length > shown ? (
        <Button kind="text" size="medium" label="Show more days" onPress={() => setShown(shown + 14)} />
      ) : null}
    </Panel>
  )
}
