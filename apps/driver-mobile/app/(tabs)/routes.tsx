import { useMemo } from "react"
import { View } from "react-native"
import { Card, ProgressBar, Screen, TabHeader, Text, TourTarget, type, useUi } from "@workspace/mobile-ui"
import { bestTimes, formatHours, formatKm, sampleTelemetry } from "@workspace/ops-contracts/driver-sample"

import { RoutesMap } from "@/components/maps/routes-map"
import { RoutesLoading } from "@/components/app/skeleton"
import { withProfileGate } from "@/components/profile-setup/with-profile-gate"
import { SampleTag } from "@/components/ui/sample-tag"

const DAYS: Record<string, string> = {
  Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday",
}

/** The same seven sample days driver-web shows, so the two agree. Nothing records trips yet, so every figure is tagged. */
function RoutesScreen() {
  const ui = useUi()
  const t = useMemo(() => sampleTelemetry({ range: "7d" }), [])
  const top = t.areas[0]?.value ?? 0
  const best = bestTimes(t.heat, 1)[0]
  return (
    <Screen
      header={
        <>
          <TabHeader title="Routes" />
          {/* Outside the scroll, so dragging the map moves the map. */}
          <TourTarget id="routes-map" style={{ height: 250 }}>
            <RoutesMap />
          </TourTarget>
        </>
      }
    >
      <Card>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={type.card} accessibilityRole="header">
              Best areas this week
            </Text>
            <Text style={{ ...type.meta, color: ui.muted }}>Ranked by hours your screen was on</Text>
          </View>
          <SampleTag />
        </View>
        {t.areas.map((area, i) => {
          const days = t.days.filter((d) => d.area === area.name)
          const plays = days.reduce((sum, d) => sum + d.plays, 0)
          return (
            <View key={area.name} style={{ gap: 6 }} accessible>
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Text style={{ ...type.row, color: ui.muted }}>{i + 1}</Text>
                <Text style={{ ...type.row, flex: 1 }}>{area.name}</Text>
                <Text style={type.row}>{formatHours(area.value)}</Text>
              </View>
              <ProgressBar fraction={top ? area.value / top : 0} />
              <Text style={{ ...type.meta, color: ui.muted }}>
                {days.length} {days.length === 1 ? "day" : "days"} · {plays.toLocaleString("en-KE")} ad plays
              </Text>
            </View>
          )
        })}
        <Text style={type.body}>
          In the last 7 days your screen was on for {formatHours(t.totals.hours)} over {formatKm(t.totals.km)}.
        </Text>
        {best ? (
          <Text style={type.body}>
            <Text style={{ ...type.body, fontWeight: "700" }}>Best time: </Text>
            {DAYS[best.day] ?? best.day}, {best.band}.
          </Text>
        ) : null}
      </Card>
      <Text style={{ ...type.meta, color: ui.muted }}>
        These are sample figures. Your real routes appear once your screen reports where it has been.
      </Text>
      <View style={{ height: 60 }} />
    </Screen>
  )
}

export default withProfileGate(RoutesScreen, RoutesLoading)
