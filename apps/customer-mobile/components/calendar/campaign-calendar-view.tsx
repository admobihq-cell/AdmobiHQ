import { useMemo, useState } from "react"
import { useRouter } from "expo-router"
import { Alert, View } from "react-native"
import { Card, CardHeader, GAP, LoadError, Row, Text, TourTarget, type, useBlockedReason, useHideAmounts, useUi } from "@workspace/mobile-ui"
import { formatKes, type CampaignDto } from "@workspace/ops-contracts"
import { flightRange } from "@workspace/ops-contracts/campaign-flight"

import { FlightCalendar, flightColors, type FlightPlanRange } from "@/components/calendar/flight-calendar"
import type { Flight } from "@/components/calendar/calendar-model"
import { addDays, formatDayHeading, parseDayIso, resolveFlight, toDayIso, type DayIso } from "@/lib/campaign-calendar"
import { budgetOf, campaignPill, plainKes } from "@/lib/campaign-view"
import { formatCampaignError, useUpdateCampaign } from "@/lib/use-campaigns"
import { useOrgPermissions } from "@/lib/use-org"

/** The API answers 409 for anything else, so the calendar refuses the gesture
 * rather than showing a bar snap back a second later. */
const EDITABLE_STATUSES = new Set(["draft", "changes_requested", "rejected"])

/** What the bar colours mean, named like the pills. */
const COLOUR_KEY: Pick<CampaignDto, "status" | "flight_phase">[] = [
  { status: "approved", flight_phase: "live" },
  { status: "approved", flight_phase: "scheduled" },
  { status: "submitted", flight_phase: "unscheduled" },
  { status: "changes_requested", flight_phase: "unscheduled" },
  { status: "draft", flight_phase: "unscheduled" },
  { status: "approved", flight_phase: "completed" },
]

function toFlight(campaign: CampaignDto, canPlan: boolean): Flight | null {
  const window = resolveFlight(campaign)
  if (!window) return null
  return {
    id: campaign.id,
    name: campaign.name,
    status: campaign.status,
    flightPhase: campaign.flight_phase,
    market: campaign.market,
    editable: canPlan && EDITABLE_STATUSES.has(campaign.status),
    startsOn: window.startsOn,
    endsOn: window.endsOn,
  }
}

export function CampaignCalendarView({ campaigns }: { campaigns: CampaignDto[] }) {
  const { hideAll } = useHideAmounts()
  const router = useRouter()
  const ui = useUi()
  const update = useUpdateCampaign()
  const { can } = useOrgPermissions()
  const canPlan = useBlockedReason() === null && can("campaigns:write")

  /** Money already committed: approved campaigns whose flight hasn't finished.
   * Mirrors isActive() in apps/api/lib/campaigns/campaign-statement.ts and the same tile
   * on customer-web, so the phone, the browser and the PDF all show one
   * number. */
  const activeCampaigns = useMemo(
    () =>
      campaigns.filter(
        (campaign) => campaign.flight_phase === "live" || campaign.flight_phase === "scheduled",
      ),
    [campaigns],
  )
  const activeBudget = useMemo(
    () => activeCampaigns.reduce((sum, c) => sum + Number(c.budget_kes ?? 0), 0),
    [activeCampaigns],
  )

  const [selectedIso, setSelectedIso] = useState<DayIso>(() => toDayIso(new Date()))
  const [rangeStart, setRangeStart] = useState<DayIso>(() => toDayIso(new Date()))
  const [rangeEnd, setRangeEnd] = useState<DayIso>(() => toDayIso(new Date()))

  const flights = useMemo(
    () => campaigns.map((c) => toFlight(c, canPlan)).filter((flight): flight is Flight => flight !== null),
    [campaigns, canPlan],
  )

  const unscheduled = useMemo(
    () => campaigns.filter((campaign) => !resolveFlight(campaign)),
    [campaigns],
  )

  const selectedFlights = useMemo(
    () => flights.filter((f) => selectedIso >= f.startsOn && selectedIso <= f.endsOn),
    [flights, selectedIso],
  )

  const inViewFlights = useMemo(
    () => flights.filter((f) => f.startsOn <= rangeEnd && f.endsOn >= rangeStart),
    [flights, rangeEnd, rangeStart],
  )

  const refusePast = () => Alert.alert("Those dates have passed", "Pick today or a later day.")

  function reschedule(id: number, startsOn: DayIso, endsOn: DayIso) {
    const today = toDayIso(new Date())
    // A flight that has already begun keeps its start; it just can't be given one in the past.
    const begun = flights.find((f) => f.id === id)?.startsOn === startsOn
    if (endsOn < today || (startsOn < today && !begun)) return refusePast()
    update.mutate({ id, data: { starts_on: startsOn, ends_on: endsOn } })
  }

  function moveFlight(id: number, dayDelta: number) {
    const flight = flights.find((f) => f.id === id)
    if (!flight || dayDelta === 0) return
    reschedule(
      id,
      toDayIso(addDays(parseDayIso(flight.startsOn), dayDelta)),
      toDayIso(addDays(parseDayIso(flight.endsOn), dayDelta)),
    )
  }

  function resizeFlight(id: number, edge: "start" | "end", dayDelta: number) {
    const flight = flights.find((f) => f.id === id)
    if (!flight || dayDelta === 0) return
    let start = flight.startsOn
    let end = flight.endsOn
    if (edge === "start") {
      start = toDayIso(addDays(parseDayIso(flight.startsOn), dayDelta))
      if (start > end) start = end
    } else {
      end = toDayIso(addDays(parseDayIso(flight.endsOn), dayDelta))
      if (end < start) end = start
    }
    reschedule(id, start, end)
  }

  function planRange(range: FlightPlanRange) {
    if (!canPlan) return
    const today = toDayIso(new Date())
    if (range.endsOn < today) return refusePast()
    const startsOn = range.startsOn < today ? today : range.startsOn
    setSelectedIso(startsOn)
    router.push({
      pathname: "/campaigns/new",
      params: { startsOn, endsOn: range.endsOn },
    })
  }

  const flightRow = (flight: Flight) => {
    const campaign = campaigns.find((c) => c.id === flight.id)!
    const budget = budgetOf(campaign)
    return (
      <Row
        key={flight.id}
        tile={<View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: flightColors(ui, flight).bg }} />}
        title={flight.name}
        detail={`${campaignPill(campaign).label} · ${flightRange(flight.startsOn, flight.endsOn)}`}
        value={budget === null ? undefined : hideAll(plainKes(budget))}
        onPress={() => router.push(`/campaigns/${flight.id}`)}
      />
    )
  }

  return (
    <View style={{ gap: GAP }}>
      {update.error ? <LoadError message={formatCampaignError(update.error)} /> : null}

      <TourTarget id="calendar-grid">
        <FlightCalendar
          flights={flights}
          selectedIso={selectedIso}
          onSelectDay={setSelectedIso}
          onDatesChange={(start, end) => {
            setRangeStart(start)
            setRangeEnd(end)
          }}
          onPlanRange={planRange}
          onMoveFlight={moveFlight}
          onResizeFlight={resizeFlight}
        />
      </TourTarget>
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 6 }}>
        {COLOUR_KEY.map((c) => {
          const { label } = campaignPill(c)
          return (
            <View key={label} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <View
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: 6,
                  borderWidth: 1,
                  borderColor: ui.border,
                  backgroundColor: flightColors(ui, { status: c.status, flightPhase: c.flight_phase }).bg,
                }}
              />
              <Text style={{ ...type.meta, color: ui.muted }}>{label}</Text>
            </View>
          )
        })}
      </View>
      <Text style={{ ...type.meta, color: ui.muted }}>
        Hold a day to plan a flight from it. Hold a draft to move it, or drag its ends. Campaigns in review or approved
        can&apos;t be moved.
      </Text>

      <Card flush>
        <CardHeader
          title={formatDayHeading(selectedIso)}
          action={
            canPlan
              ? { label: "Plan a flight", onPress: () => planRange({ startsOn: selectedIso, endsOn: selectedIso }) }
              : undefined
          }
        />
        {selectedFlights.length === 0 ? (
          <Text style={{ ...type.body, color: ui.muted, paddingHorizontal: 14, paddingBottom: 14, paddingTop: 4 }}>
            Nothing runs on this day.
          </Text>
        ) : (
          selectedFlights.map(flightRow)
        )}
      </Card>

      <Card flush>
        <CardHeader title="In view" detail={String(inViewFlights.length)} />
        {inViewFlights.length === 0 ? (
          <Text style={{ ...type.body, color: ui.muted, paddingHorizontal: 14, paddingBottom: 14, paddingTop: 4 }}>
            Nothing booked in these dates yet.
          </Text>
        ) : (
          inViewFlights.map(flightRow)
        )}
        <View style={{ height: 1, backgroundColor: ui.hairline }} />
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, padding: 14 }}>
          <Text style={{ ...type.meta, color: ui.muted, flexShrink: 1 }}>Active budget · approved only</Text>
          <Text style={{ ...type.amount, fontWeight: "800", color: ui.moneyText }}>{formatKes(activeBudget)}</Text>
        </View>
      </Card>

      {unscheduled.length > 0 ? (
        <Card flush>
          <CardHeader title="No dates yet" detail={String(unscheduled.length)} />
          {unscheduled.map((campaign) => {
            const editable = canPlan && EDITABLE_STATUSES.has(campaign.status)
            return (
              <Row
                key={campaign.id}
                title={campaign.name}
                detail={editable ? `Tap to start it on ${formatDayHeading(selectedIso)}` : campaignPill(campaign).label}
                onPress={
                  editable && !update.isPending ? () => reschedule(campaign.id, selectedIso, selectedIso) : undefined
                }
              />
            )
          })}
        </Card>
      ) : null}
    </View>
  )
}
