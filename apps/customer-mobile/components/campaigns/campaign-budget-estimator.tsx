import { useMemo, useState } from "react"
import { View } from "react-native"
import { Button, Card, Chip, IconButton, Text, type, useUi } from "@workspace/mobile-ui"
import {
  MIN_PLAYS_PER_DAY,
  bikeSidesOptions,
  calculateCampaignEstimate,
  flightDaysBetween,
  formatKes,
  formatKesPrecise,
  marketRateNote,
  slotLengthOptions,
  zoneForMarket,
} from "@workspace/ops-contracts"

/** Small moves while the number is small, bigger ones as it grows. */
const stepFor = (n: number) => (n < 20 ? 1 : n < 50 ? 5 : 10)
const MAX_UNITS = 500
const MAX_PLAYS = 200

function Stepper({
  label,
  value,
  min,
  max,
  onChange,
  step,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (next: number) => void
  step?: number
}) {
  const down = Math.max(min, value - (step ?? stepFor(value - 1)))
  const up = Math.min(max, value + (step ?? stepFor(value)))
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Text style={{ ...type.body, fontSize: 15, flex: 1 }}>{label}</Text>
      <View style={{ opacity: value <= min ? 0.4 : 1 }}>
        <IconButton icon="minus" size={44} label={`Fewer: ${label}`} onPress={() => onChange(down)} />
      </View>
      <Text style={{ ...type.section, minWidth: 48, textAlign: "center" }} accessibilityLiveRegion="polite">
        {value}
      </Text>
      <View style={{ opacity: value >= max ? 0.4 : 1 }}>
        <IconButton icon="plus" size={44} label={`More: ${label}`} onPress={() => onChange(up)} />
      </View>
    </View>
  )
}

/**
 * Prices the flight on the same rate card as the website and the web wizard: the zone and the
 * arithmetic come from `@workspace/ops-contracts`, so there's no second copy of the numbers.
 */
export function CampaignBudgetEstimator({
  format,
  market,
  startsOn,
  endsOn,
  onApply,
}: {
  format: string
  market: string | null
  startsOn: string
  endsOn: string
  onApply: (total: number) => void
}) {
  const ui = useUi()
  const [screens, setScreens] = useState(20)
  const [slotSeconds, setSlotSeconds] = useState(15)
  const [playsPerDay, setPlaysPerDay] = useState(MIN_PLAYS_PER_DAY)
  const [bikes, setBikes] = useState(20)
  const [sides, setSides] = useState(1)

  const zone = zoneForMarket(market)
  const days = flightDaysBetween(startsOn, endsOn)
  const estimate = useMemo(
    () =>
      calculateCampaignEstimate({
        format,
        zoneMultiplier: zone.multiplier,
        days,
        screens,
        slotSeconds,
        playsPerDay,
        bikes,
        sides,
      }),
    [format, zone.multiplier, days, screens, slotSeconds, playsPerDay, bikes, sides],
  )

  if (days === 0) {
    return (
      <Text style={{ ...type.body, color: ui.muted }}>
        Pick your dates and we&apos;ll price the flight on the same rate card the website quotes.
      </Text>
    )
  }

  return (
    <View style={{ gap: 12 }}>
      {format !== "delivery_bike" ? (
        <Card>
          <Text style={type.card}>Taxi tops</Text>
          <Stepper label="Screens" value={screens} min={1} max={MAX_UNITS} onChange={setScreens} />
          <Stepper
            label="Plays per day, each"
            value={playsPerDay}
            min={MIN_PLAYS_PER_DAY}
            max={MAX_PLAYS}
            step={10}
            onChange={setPlaysPerDay}
          />
          <Text style={{ ...type.body, fontSize: 15 }}>Length of your ad</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {slotLengthOptions.map((option) => (
              <Chip
                key={option.seconds}
                label={option.label}
                selected={option.seconds === slotSeconds}
                onPress={() => setSlotSeconds(option.seconds)}
              />
            ))}
          </View>
          {estimate.screen ? (
            <Text style={{ ...type.meta, color: ui.muted }}>
              {formatKesPrecise(estimate.screen.pricePerPlay)} a play · {formatKes(estimate.screen.total)}
            </Text>
          ) : null}
        </Card>
      ) : null}
      {format !== "taxi_top" ? (
        <Card>
          <Text style={type.card}>Delivery bikes</Text>
          <Stepper label="Bikes" value={bikes} min={1} max={MAX_UNITS} onChange={setBikes} />
          <Stepper label="Sides per bike" value={sides} min={1} max={bikeSidesOptions.length} step={1} onChange={setSides} />
          {estimate.bike ? (
            <Text style={{ ...type.meta, color: ui.muted }}>
              {formatKesPrecise(estimate.bike.pricePerSidePerDay)} a side each day · {formatKes(estimate.bike.total)}
            </Text>
          ) : null}
        </Card>
      ) : null}
      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <Text style={{ ...type.label, color: ui.muted }}>Estimate</Text>
          <Text style={{ ...type.section, fontWeight: "800" }} accessibilityLiveRegion="polite">
            {formatKes(estimate.total)}
          </Text>
        </View>
        <Text style={{ ...type.meta, color: ui.muted }}>
          {zone.name}, {zone.multiplier.toFixed(1)}x. {marketRateNote(market)} Your account manager confirms the final
          rate during review.
        </Text>
        <Button kind="secondary" size="medium" label="Use this as my budget" onPress={() => onApply(estimate.total)} />
      </Card>
    </View>
  )
}
