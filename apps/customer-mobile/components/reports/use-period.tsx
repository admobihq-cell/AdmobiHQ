import { useState, type ReactNode } from "react"
import type { DateRangeKey } from "@workspace/ops-contracts"
import { flightRange } from "@workspace/ops-contracts/campaign-flight"
import type { RangeParams } from "@workspace/ops-contracts/customer-paths"

import { FlightPickerSheet } from "@/components/campaigns/flight-picker-sheet"

type PeriodKey = DateRangeKey | "custom"

const PRESETS: { value: PeriodKey; label: string }[] = [
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "all", label: "All time" },
]

/** The period a screen covers: a preset, or two dates picked from the calendar. */
export function usePeriod(
  initial: DateRangeKey,
  onChange?: () => void,
  /** A period a link asks for. */
  linked: RangeParams = {},
): {
  /** What the API takes. */
  range: RangeParams
  value: PeriodKey
  label: string
  options: { value: PeriodKey; label: string }[]
  select: (value: PeriodKey) => void
  /** Shows a period saved or linked to, without opening the calendar. */
  open: (range: RangeParams) => void
  /** The calendar is up. A sheet that offers these options hides meanwhile: iOS shows one at a time. */
  picking: boolean
  /** Render this beside the screen. */
  calendar: ReactNode
} {
  const datesOf = ({ from, to }: RangeParams) => (from && to ? { from, to } : null)
  const presetOf = ({ range }: RangeParams) => PRESETS.find((p) => p.value === range)?.value ?? initial
  const [preset, setPreset] = useState<PeriodKey>(presetOf(linked))
  const [dates, setDates] = useState(datesOf(linked))
  const [picking, setPicking] = useState(false)

  const custom = dates ? flightRange(dates.from, dates.to) : "Choose dates"
  const options = [...PRESETS, { value: "custom" as const, label: custom }]
  const value: PeriodKey = dates ? "custom" : preset

  return {
    range: dates ?? { range: preset },
    value,
    label: options.find((o) => o.value === value)!.label,
    options,
    select: (next) => {
      if (next === "custom") return setPicking(true)
      setDates(null)
      setPreset(next)
      onChange?.()
    },
    open: (next) => {
      setDates(datesOf(next))
      setPreset(presetOf(next))
    },
    picking,
    calendar: picking ? (
      <FlightPickerSheet
        past
        startsOn={dates?.from ?? ""}
        endsOn={dates?.to ?? ""}
        onClose={() => setPicking(false)}
        onDone={(from, to) => {
          setDates({ from, to })
          setPicking(false)
          onChange?.()
        }}
      />
    ) : null,
  }
}
