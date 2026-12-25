"use client"

import { Check } from "lucide-react"
import {
  CAMPAIGN_MARKETS,
  DAYPARTS,
  DAYPART_HOURS,
  DAYPART_LABELS,
  FOOTFALL_BY_AREA,
  FOOTFALL_LEVELS,
  FOOTFALL_NOTE,
  FOOTFALL_RHYTHM,
  spaceState,
  type Daypart,
  type SlotCell,
} from "@workspace/ops-contracts"

import { cn } from "@workspace/ui/lib/utils"

const hoursIn = (d: Daypart) => (DAYPART_HOURS[d].to - DAYPART_HOURS[d].from + 24) % 24
const LINE_COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)"]

/**
 * Areas down the side, times of day across the top, shaded by how busy each usually is. The row and
 * column headings are the controls: a campaign runs in every area it picked at every time it picked.
 * A time of day that is full in all the chosen areas can't be picked.
 */
export function FootfallPicker({
  markets,
  onToggleMarket,
  dayparts,
  onToggleDaypart,
  cells,
  slotSeconds,
}: {
  markets: string[]
  onToggleMarket: (market: string) => void
  dayparts: Daypart[]
  onToggleDaypart: (daypart: Daypart) => void
  cells: SlotCell[] | undefined
  slotSeconds: number
}) {
  const isFull = (d: Daypart) =>
    markets.length > 0 && markets.every((m) => spaceState(cells, m, d, slotSeconds) === "full")

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <h3 className="text-sm font-medium">Areas and times</h3>
          <p className="text-xs text-muted-foreground">Weekday. {FOOTFALL_NOTE}</p>
        </div>
        <div>
          <table className="w-full table-fixed border-separate border-spacing-0.5 sm:border-spacing-1 text-xs">
            <thead>
              <tr>
                <th scope="col" className="w-20 sm:w-32"><span className="sr-only">Area</span></th>
                {DAYPARTS.map((d) => {
                  const on = dayparts.includes(d)
                  const full = isFull(d)
                  return (
                    <th key={d} scope="col" className="p-0 font-normal">
                      <button
                        type="button"
                        aria-pressed={on}
                        // A full one that's already picked can still be taken off.
                        disabled={full && !on}
                        onClick={() => onToggleDaypart(d)}
                        className={cn(
                          "h-14 w-full rounded-md border px-1 text-center sm:px-2 sm:text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
                          on ? "border-primary bg-primary text-primary-foreground" : "border-input hover:bg-muted",
                        )}
                      >
                        <span className="flex items-center justify-center gap-1 font-medium sm:justify-start sm:text-sm">
                          {on ? <Check className="hidden size-3.5 sm:block" aria-hidden /> : null}
                          {DAYPART_LABELS[d]}
                        </span>
                        <span className={on ? "text-primary-foreground/80" : "text-muted-foreground"}>
                          {full ? "Fully booked" : DAYPART_HOURS[d].label}
                        </span>
                      </button>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {CAMPAIGN_MARKETS.map((market) => {
                const picked = markets.includes(market)
                return (
                  <tr key={market}>
                    <th scope="row" className="p-0 font-normal">
                      <button
                        type="button"
                        aria-pressed={picked}
                        onClick={() => onToggleMarket(market)}
                        className={cn(
                          "flex h-11 w-full items-center gap-1.5 rounded-md border px-1.5 text-left sm:px-2 sm:text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                          picked ? "border-primary bg-primary text-primary-foreground" : "border-input hover:bg-muted",
                        )}
                      >
                        {picked ? <Check className="hidden size-3.5 shrink-0 sm:block" aria-hidden /> : null}
                        <span>{market}</span>
                      </button>
                    </th>
                    {DAYPARTS.map((d) => {
                      const level = FOOTFALL_BY_AREA[market][d]
                      const chosen = picked && dayparts.includes(d)
                      const space = picked ? spaceState(cells, market, d, slotSeconds) : "unknown"
                      return (
                        <td
                          key={d}
                          className={cn(
                            "h-11 rounded-md px-0.5 text-center",
                            chosen ? "ring-2 ring-primary ring-inset" : "text-foreground/80",
                          )}
                          style={{ background: `color-mix(in oklch, var(--chart-1) ${8 + level * 14}%, transparent)` }}
                        >
                          <span className="block">{FOOTFALL_LEVELS[level]}</span>
                          {space === "full" ? (
                            <span className="block font-medium">Full</span>
                          ) : space === "some_days_full" ? (
                            <span className="block font-medium">Part full</span>
                          ) : null}
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      <figure className="space-y-2">
        <figcaption className="flex flex-wrap items-baseline justify-between gap-x-4">
          <span className="text-sm font-medium">Who is out, hour by hour</span>
          <span className="text-xs text-muted-foreground">{FOOTFALL_NOTE}</span>
        </figcaption>
        <div className="relative h-36" role="img" aria-label="Commuters peak around 8 am and 5 to 6 pm, shoppers from midday to 6 pm, and nightlife from 8 pm to midnight.">
          <div className="absolute inset-0 flex gap-0.5" aria-hidden>
            {DAYPARTS.map((d) => (
              <div
                key={d}
                className={cn("rounded-md", dayparts.includes(d) ? "bg-primary/10" : "bg-muted/50")}
                style={{ flexGrow: hoursIn(d), flexBasis: 0 }}
              />
            ))}
          </div>
          <svg viewBox="0 0 24 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
            {FOOTFALL_RHYTHM.map((line, i) => (
              <polyline
                key={line.key}
                points={line.hours.map((v, h) => `${h + 0.5},${96 - v * 0.9}`).join(" ")}
                fill="none"
                stroke={LINE_COLORS[i]}
                strokeWidth={2}
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
        </div>
        <div className="flex gap-0.5 text-xs text-muted-foreground" aria-hidden>
          {DAYPARTS.map((d) => (
            <span key={d} className="min-w-0 truncate" style={{ flexGrow: hoursIn(d), flexBasis: 0 }}>
              {DAYPART_LABELS[d]}
            </span>
          ))}
        </div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {FOOTFALL_RHYTHM.map((line, i) => (
            <li key={line.key} className="flex items-center gap-1.5">
              <span className="h-0.5 w-4 rounded-full" style={{ background: LINE_COLORS[i] }} aria-hidden />
              {line.label}
            </li>
          ))}
        </ul>
      </figure>
    </div>
  )
}
