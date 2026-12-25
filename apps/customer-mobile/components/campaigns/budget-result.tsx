import { View } from "react-native"
import { Button, Card, Text, type, useUi } from "@workspace/mobile-ui"
import { formatKes, formatKesPrecise, type BookingPreview } from "@workspace/ops-contracts"

const num = (n: number) => n.toLocaleString("en-KE")

function Line({ label, detail, value }: { label: string; detail?: string; value: string }) {
  const ui = useUi()
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
      <Text style={{ ...type.body, fontSize: 15, flex: 1 }}>
        {label} {detail ? <Text style={{ ...type.meta, color: ui.muted }}>{detail}</Text> : null}
      </Text>
      <Text style={type.label}>{value}</Text>
    </View>
  )
}

/** What the typed budget buys, or why it can't be booked and the budget that can. */
export function BudgetResult({
  preview,
  bikesOnly,
  bikes,
  budgetKes,
  budgetLocked,
  availabilityFailed,
  onUseBudget,
}: {
  preview: BookingPreview | null
  bikesOnly: boolean
  bikes: number
  budgetKes: number
  budgetLocked: boolean
  availabilityFailed: boolean
  onUseBudget: (kes: number) => void
}) {
  const ui = useUi()
  const muted = { ...type.body, fontSize: 15, color: ui.muted }
  if (!preview) return <Text style={muted}>Pick your dates and areas and enter a budget to see what it buys.</Text>

  const { days, plays, areas, bikesKes, refusal } = preview
  if (refusal?.reason === "too_long") {
    return <Text style={muted}>That flight is too long to book in one go. Keep it to one year or less.</Text>
  }
  const bikeCount = `${num(bikes)} ${bikes === 1 ? "bike" : "bikes"}`
  const dayCount = `${days} ${days === 1 ? "day" : "days"}`
  const suggestion = bikesOnly
    ? budgetKes < bikesKes
      ? Math.ceil(bikesKes)
      : null
    : refusal?.reason === "no_space" && refusal.maxBudgetKes > 0
      ? refusal.maxBudgetKes
      : null

  return (
    <Card>
      <View accessibilityLiveRegion="polite" style={{ gap: 8 }}>
        {bikesOnly ? (
          <>
            <Text style={type.heading}>{bikeCount}</Text>
            <Text style={muted}>
              for {dayCount} costs {formatKes(bikesKes)}.{budgetKes < bikesKes ? " Your budget is less than that." : ""}
            </Text>
          </>
        ) : refusal ? (
          <>
            <Text style={type.card}>
              {refusal.reason === "too_small" ? "This budget is too small to buy a play" : "Not enough space is free"}
            </Text>
            <Text style={muted}>
              {refusal.reason === "too_small"
                ? bikesKes > 0
                  ? `The bikes take ${formatKes(bikesKes)}. Raise the budget or choose fewer bikes.`
                  : "Raise the budget, or choose a shorter ad."
                : refusal.maxBudgetKes > 0
                  ? `Up to ${formatKes(refusal.maxBudgetKes)} fits these areas, times and dates. You can also add an area, a time of day or more days.`
                  : "These areas, times and dates are fully booked. Try other ones."}
            </Text>
          </>
        ) : (
          <>
            <Text style={type.heading}>{num(plays)} plays</Text>
            <Text style={muted}>
              About {num(Math.round(plays / days))} a day for {dayCount}, on every Admobi screen that passes through your
              areas at the times you picked.
            </Text>
            {areas.map((a) => (
              <Line key={a.market} label={a.market} detail={`${formatKesPrecise(a.pricePerPlay)} a play`} value={`${num(a.plays)} plays`} />
            ))}
            {bikesKes > 0 ? <Line label={bikeCount} value={formatKes(bikesKes)} /> : null}
          </>
        )}
      </View>
      {suggestion !== null && !budgetLocked ? (
        <Button kind="secondary" size="medium" label={`Use ${formatKes(suggestion)}`} onPress={() => onUseBudget(suggestion)} />
      ) : null}
      {availabilityFailed ? (
        <Text style={{ ...type.meta, color: ui.muted }}>
          We couldn&apos;t check what&apos;s free right now. We&apos;ll check again when you submit.
        </Text>
      ) : null}
    </Card>
  )
}
