import { useState, type ReactNode } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import { Button, Icon, LoadError, Screen, Text } from "@workspace/mobile-ui"
import { useQuery } from "@tanstack/react-query"
import { ChartSkeleton, KpiStripSkeleton, RangeToolbar, StatusPill, type ChartPalette } from "@workspace/mobile-charts"
import type { OpsClient } from "@workspace/ops-api-client"
import type { DateRangeKey, StatusTone } from "@workspace/ops-contracts"

import { useChartPalette } from "@/lib/chart-palette"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsAuthReady, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"

/**
 * The frame every ops dashboard shares (`AccessGate` already checked the permission): the range toolbar, pull to refresh, skeletons and the error banner. `name` is the cache key part, so
 * the Campaigns tabs each keep their own data.
 */
export function DashboardScreen<T>({
  title,
  name,
  load,
  header,
  children,
}: {
  title: string
  name: string
  load: (client: OpsClient, range: DateRangeKey) => Promise<T>
  /** Sits above the range toolbar (the Campaigns tabs). */
  header?: (palette: ChartPalette) => ReactNode
  children: (data: T, palette: ChartPalette) => ReactNode
}) {
  usePageHeader(title)
  const palette = useChartPalette()
  const client = useOpsClient()
  const authReady = useOpsAuthReady()
  const [range, setRange] = useState<DateRangeKey>("30d")

  const query = useQuery({
    queryKey: ["ops-dashboards", name, range] as const,
    queryFn: () => load(client, range),
    enabled: authReady,
    // Keep the old figures on screen while a new range loads, but never another tab's: its shape differs.
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[1] === name ? previous : undefined),
  })

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      {header?.(palette)}
      <RangeToolbar value={range} onChange={setRange} />
      {query.data ? (
        children(query.data, palette)
      ) : query.isError ? (
        <LoadError message={formatOpsError(query.error, API_URL)} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <KpiStripSkeleton palette={palette} />
          <ChartSkeleton palette={palette} />
          <ChartSkeleton palette={palette} />
        </>
      )}
    </Screen>
  )
}

export type QueueItem = {
  key: string
  title: string
  meta?: string
  /** A second, longer line: the reason and what to do next. */
  detail?: string
  tag?: { label: string; tone: StatusTone }
  /** A figure on the right: a balance, a rate, a wait. */
  trailing?: string
  onPress?: () => void
  /** Something to do about it without opening it. */
  action?: { label: string; onPress: () => void }
  /** Shows a tick box in front of the row. */
  pick?: { on: boolean; onToggle: () => void }
}

/** Rows that need a person: review queues, at-risk accounts, oldest cases. Tappable when they open a record. */
export function QueueList({ items, palette }: { items: QueueItem[]; palette: ChartPalette }) {
  return (
    <View>
      {items.map((item) => {
        const body = (
          <>
            <View style={rows.copy}>
              <Text style={[rows.title, { color: palette.text }]}>{item.title}</Text>
              {item.meta ? <Text style={[rows.meta, { color: palette.muted }]}>{item.meta}</Text> : null}
              {item.detail ? <Text style={[rows.meta, { color: palette.muted }]}>{item.detail}</Text> : null}
            </View>
            <View style={rows.side}>
              {item.tag ? <StatusPill label={item.tag.label} tone={item.tag.tone} palette={palette} /> : null}
              {item.trailing ? <Text style={[rows.trailing, { color: palette.text }]}>{item.trailing}</Text> : null}
            </View>
          </>
        )
        return (
          <View key={item.key}>
            <View style={rows.line}>
              {item.pick ? (
                <Pressable
                  onPress={item.pick.onToggle}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: item.pick.on }}
                  accessibilityLabel={`Select ${item.title}`}
                  style={rows.pick}
                >
                  <Icon name={item.pick.on ? "check-square" : "square"} size={20} color={item.pick.on ? palette.text : palette.muted} />
                </Pressable>
              ) : null}
              {item.onPress ? (
                <Pressable onPress={item.onPress} accessibilityRole="button" accessibilityLabel={`Open ${item.title}`} style={[rows.row, rows.fill]}>
                  {body}
                </Pressable>
              ) : (
                <View style={[rows.row, rows.fill]}>{body}</View>
              )}
            </View>
            {item.action ? (
              <Button size="medium" kind="secondary" icon="send" label={item.action.label} onPress={item.action.onPress} style={{ alignSelf: "flex-start", marginBottom: 10 }} />
            ) : null}
          </View>
        )
      })}
    </View>
  )
}

/** The small grey line under a headline figure. */
export function Note({ children, palette }: { children: ReactNode; palette: ChartPalette }) {
  return <Text style={[rows.meta, { color: palette.muted }]}>{children}</Text>
}

const rows = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 44, paddingVertical: 8 },
  line: { flexDirection: "row", alignItems: "center" },
  fill: { flex: 1, minWidth: 0 },
  pick: { width: 44, minHeight: 44, marginLeft: -12, alignItems: "center", justifyContent: "center" },
  copy: { flex: 1, gap: 2 },
  side: { alignItems: "flex-end", gap: 4 },
  title: { fontSize: 14, fontWeight: "600" },
  meta: { fontSize: 12, lineHeight: 17 },
  trailing: { fontSize: 14, fontVariant: ["tabular-nums"] },
})
