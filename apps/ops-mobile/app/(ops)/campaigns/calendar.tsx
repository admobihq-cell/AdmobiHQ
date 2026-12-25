import { useQuery } from "@tanstack/react-query"
import { Card, CardHeader, Divided, IconButton, InfoRow, Notice, Screen, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import {
  CAMPAIGN_MARKETS,
  DAYPART_LABELS,
  daysInRange,
  formatDate,
  formatLabel,
  nairobiDay,
  type AreaFillCell,
} from "@workspace/ops-contracts"
import { useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"

import { SkeletonListRows } from "@/components/app/skeleton"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"

const num = (n: number) => n.toLocaleString("en-KE")

const addDay = (day: string, by: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10)

/** "Morning 40% · Evening full", for the times of day that have hours set. */
function fillText(cells: AreaFillCell[]): string {
  const parts = cells.flatMap((c) => {
    if (c.capacityUnits == null) return []
    const label = DAYPART_LABELS[c.daypart]
    if (c.usedUnits > c.capacityUnits) return [`${label} oversold`]
    if (c.usedUnits === c.capacityUnits) return [`${label} full`]
    return [`${label} ${Math.round((c.usedUnits / c.capacityUnits) * 100)}%`]
  })
  return parts.length > 0 ? parts.join(" · ") : "No screen hours set"
}

/** One day at a time: how full each area is and what runs. Planning and booking are on the website. */
export default function CampaignCalendarScreen() {
  usePageHeader("Calendar")
  const ui = useUi()
  const router = useRouter()
  const client = useOpsClient()
  const [day, setDay] = useState(() => nairobiDay(new Date()))
  // A week at a time, so stepping through days doesn't load each one.
  const [from, setFrom] = useState(day)
  const to = addDay(from, 6)
  const query = useQuery({
    queryKey: ["campaigns", "calendar", from],
    queryFn: () => client.campaigns.calendar(from, to),
  })
  const step = (by: number) => {
    const next = addDay(day, by)
    setDay(next)
    if (!daysInRange(from, to).includes(next)) setFrom(by > 0 ? next : addDay(next, -6))
  }

  const running = query.data?.campaigns.filter((c) => c.starts_on <= day && c.ends_on >= day) ?? []
  const fill = query.data?.fill.filter((c) => c.day === day) ?? []
  const unbooked = query.data?.unbooked.length ?? 0

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <IconButton icon="chevron-left" label="Previous day" onPress={() => step(-1)} />
        <Text style={typeScale.card} accessibilityRole="header" accessibilityLiveRegion="polite">
          {formatDate(day)}
        </Text>
        <IconButton icon="chevron-right" label="Next day" onPress={() => step(1)} />
      </View>
      {query.error ? <ApiErrorBanner message={formatOpsError(query.error, API_URL)} onRetry={() => void query.refetch()} /> : null}
      {unbooked > 0 ? (
        <Notice
          tone="review"
          title={`${unbooked} approved ${unbooked === 1 ? "campaign has" : "campaigns have"} no space booked`}
          detail="Book it from the Calendar on the website."
        />
      ) : null}
      {query.data ? (
        <>
          <Card flush>
            <CardHeader title="How full each area is" />
            <Divided>
              {CAMPAIGN_MARKETS.map((market) => (
                <InfoRow key={market} label={market} value={fillText(fill.filter((c) => c.market === market))} />
              ))}
            </Divided>
          </Card>
          <Card flush>
            <CardHeader title="Campaigns" detail={num(running.length)} />
            {running.length === 0 ? (
              <Text style={{ ...typeScale.meta, color: ui.muted, padding: 14 }}>Nothing runs on this day.</Text>
            ) : (
              <Divided>
                {running.map((c) => (
                  <InfoRow
                    key={c.id}
                    label={c.name}
                    value={[formatLabel(c.status), c.plays > 0 ? `${num(c.plays)} plays` : null].filter(Boolean).join(" · ")}
                    onPress={() => router.push(`/(ops)/campaigns/${c.id}`)}
                  />
                ))}
              </Divided>
            )}
          </Card>
        </>
      ) : query.isPending ? (
        <SkeletonListRows lead="company" />
      ) : null}
    </Screen>
  )
}
