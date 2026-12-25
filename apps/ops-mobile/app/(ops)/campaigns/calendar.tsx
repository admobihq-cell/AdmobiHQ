import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, Card, CardHeader, Divided, IconButton, InfoRow, Row, Screen, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import {
  CAMPAIGN_MARKETS,
  DAYPART_LABELS,
  daysInRange,
  formatDate,
  formatLabel,
  nairobiDay,
  splitCampaignList,
  type AreaFillCell,
  type CampaignMarket,
  type OpsCalendarCampaign,
} from "@workspace/ops-contracts"
import { useRouter } from "expo-router"
import { useState } from "react"
import { Alert, View } from "react-native"

import { FilterMenus } from "@/components/app/filter-menus"
import { SkeletonListRows } from "@/components/app/skeleton"
import { AreaDaySheet } from "@/components/campaigns/area-day-sheet"
import { ScreenHoursSheet } from "@/components/campaigns/screen-hours-sheet"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { SearchBox } from "@/components/ui/search-box"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { sentence } from "@/lib/sentence"

const STATUSES = ["submitted", "approved", "changes_requested", "rejected", "cancelled"]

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

/** One day at a time: how full each area is, who holds it, what runs, and what still needs its space booked. */
export default function CampaignCalendarScreen() {
  usePageHeader("Calendar")
  const ui = useUi()
  const router = useRouter()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const [day, setDay] = useState(() => nairobiDay(new Date()))
  // A week at a time, so stepping through days doesn't load each one.
  const [from, setFrom] = useState(day)
  const [market, setMarket] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [text, setText] = useState("")
  const [area, setArea] = useState<CampaignMarket | null>(null)
  const [hoursOpen, setHoursOpen] = useState(false)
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
  const book = useMutation({
    mutationFn: (campaign: OpsCalendarCampaign) => client.campaigns.bookSlots(campaign.id),
    onSuccess: ({ plays }, campaign) => Alert.alert("Space booked", `${num(plays)} plays booked for ${campaign.name}.`),
    onError: (error) => Alert.alert("Couldn't book the space", formatOpsError(error, API_URL)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["campaigns"] }),
  })

  const term = text.trim().toLowerCase()
  const today = query.data?.campaigns.filter((c) => c.starts_on <= day && c.ends_on >= day) ?? []
  const running = today.filter(
    (c) =>
      (!market || splitCampaignList(c.market).includes(market)) &&
      (!status || c.status === status) &&
      (!term || `${c.name} ${c.org_name ?? ""}`.toLowerCase().includes(term)),
  )
  const fill = query.data?.fill.filter((c) => c.day === day) ?? []
  const unbooked = query.data?.unbooked ?? []

  return (
    <>
      <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <IconButton icon="chevron-left" label="Previous day" onPress={() => step(-1)} />
          <Text style={typeScale.card} accessibilityRole="header" accessibilityLiveRegion="polite">
            {formatDate(day)}
          </Text>
          <IconButton icon="chevron-right" label="Next day" onPress={() => step(1)} />
        </View>
        {query.error ? <ApiErrorBanner message={formatOpsError(query.error, API_URL)} onRetry={() => void query.refetch()} /> : null}
        {unbooked.length > 0 ? (
          <Card flush>
            <CardHeader title={`${unbooked.length} approved ${unbooked.length === 1 ? "campaign has" : "campaigns have"} no space booked`} />
            <Text style={{ ...typeScale.meta, color: ui.muted, paddingHorizontal: 14, paddingBottom: 10 }}>
              Until you book them, their plays aren't counted and the areas look emptier than they are.
            </Text>
            <Divided>
              {unbooked.map((c) => (
                <Row
                  key={c.id}
                  title={c.name}
                  detail={`${c.org_name ?? "No advertiser"} · ${c.market ?? "No area"}`}
                  trailing={
                    <Button
                      kind="secondary"
                      size="medium"
                      label="Book space"
                      loading={book.isPending && book.variables.id === c.id}
                      disabled={book.isPending}
                      onPress={() => book.mutate(c)}
                    />
                  }
                />
              ))}
            </Divided>
          </Card>
        ) : null}
        <SearchBox value={text} onChange={setText} placeholder="Campaign or advertiser" />
        <FilterMenus
          menus={[
            { label: "Area", options: CAMPAIGN_MARKETS.map((m) => ({ value: m, label: m })), value: market, onChange: setMarket },
            { label: "Status", options: STATUSES.map((s) => ({ value: s, label: sentence(s) })), value: status, onChange: setStatus },
          ]}
        />
        {query.data ? (
          <>
            <Card flush>
              <CardHeader title="How full each area is" action={{ label: "Screen hours", onPress: () => setHoursOpen(true) }} />
              <Divided>
                {CAMPAIGN_MARKETS.filter((m) => !market || m === market).map((m) => (
                  <InfoRow key={m} label={m} value={fillText(fill.filter((c) => c.market === m))} onPress={() => setArea(m)} />
                ))}
              </Divided>
            </Card>
            <Card flush>
              <CardHeader title="Campaigns" detail={num(running.length)} />
              {running.length === 0 ? (
                <Text style={{ ...typeScale.meta, color: ui.muted, padding: 14 }}>
                  {today.length > 0 ? "No campaigns match these filters." : "Nothing runs on this day."}
                </Text>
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
      <AreaDaySheet
        area={area}
        day={day}
        cells={fill.filter((c) => c.market === area)}
        onClose={() => setArea(null)}
        onOpenCampaign={(id) => {
          setArea(null)
          router.push(`/(ops)/campaigns/${id}`)
        }}
      />
      {hoursOpen ? <ScreenHoursSheet onClose={() => setHoursOpen(false)} /> : null}
    </>
  )
}
