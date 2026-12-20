import { zoneShares } from "@/lib/case-studies/display"

const count = (n: number) => n.toLocaleString("en-KE")

/**
 * Plays by zone drawn as stops on one route: each stretch's length is that zone's share of
 * the counted plays. Horizontal from md up; a vertical route with share bars on phones.
 */
export function RouteLine({ zones }: { zones: { id?: string | null; zone: string; plays: number }[] }) {
  const stops = zoneShares(zones)

  return (
    <>
      {/* Desktop: one horizontal route. min-w keeps a tiny zone's label readable. */}
      <ol className="hidden md:flex">
        {stops.map((stop, index) => (
          <li
            key={zones[index]?.id ?? stop.zone}
            className="min-w-[7.5rem] pr-4"
            style={{ flexGrow: Math.max(stop.share, 0.001), flexBasis: 0 }}
          >
            <div aria-hidden className="relative h-5">
              <span className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 bg-primary" />
              <span className="absolute left-0 top-1/2 size-4 -translate-y-1/2 rounded-full border-[3px] border-primary bg-background" />
              {index === stops.length - 1 ? (
                <span className="absolute -right-4 top-1/2 size-4 -translate-y-1/2 rounded-full bg-primary" />
              ) : null}
            </div>
            <p className="mt-4 font-medium text-foreground">{stop.zone}</p>
            <p className="text-sm tabular-nums text-muted-foreground">
              {count(stop.plays)} plays, {stop.percent}
            </p>
          </li>
        ))}
      </ol>

      {/* Phones: the same route running down the page. */}
      <ol className="md:hidden">
        {stops.map((stop, index) => (
          <li key={zones[index]?.id ?? stop.zone} className="grid grid-cols-[1rem_minmax(0,1fr)] gap-4">
            <div aria-hidden className="relative">
              <span
                className={`absolute left-1/2 w-1 -translate-x-1/2 bg-primary ${index === 0 ? "top-2" : "top-0"} ${
                  index === stops.length - 1 ? "h-2" : "bottom-0"
                }`}
              />
              <span className="absolute left-0 top-0.5 size-4 rounded-full border-[3px] border-primary bg-background" />
            </div>
            <div className="min-w-0 pb-6">
              <p className="font-medium text-foreground">{stop.zone}</p>
              <p className="text-sm tabular-nums text-muted-foreground">
                {count(stop.plays)} plays, {stop.percent}
              </p>
              <div aria-hidden className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary" style={{ width: `${stop.share * 100}%` }} />
              </div>
            </div>
          </li>
        ))}
      </ol>
    </>
  )
}
