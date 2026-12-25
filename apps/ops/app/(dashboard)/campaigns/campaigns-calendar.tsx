"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronLeft, ChevronRight, Clock } from "lucide-react"
import { toast } from "sonner"
import {
  CAMPAIGN_MARKETS,
  DAYPARTS,
  DAYPART_LABELS,
  capacityUnits,
  daysInRange,
  flightDaysBetween,
  nairobiDay,
  splitCampaignList,
  type AreaCapacityDto,
  type AreaFillCell,
  type CampaignMarket,
  type OpsCalendarCampaign,
} from "@workspace/ops-contracts"
import { formatApiError } from "@workspace/ops-api-client"

import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Input } from "@workspace/ui/components/input"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@workspace/ui/components/sheet"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { cn } from "@workspace/ui/lib/utils"
import { StatusBadge } from "@/components/entity/status-badge"
import { FilterSelect } from "@/components/ui/table-toolbar"
import { formatLabel } from "@/lib/format"
import { useOpsClient } from "@/lib/ops-client"

const STATUSES = ["submitted", "approved", "changes_requested", "rejected", "cancelled"]
const num = (n: number) => n.toLocaleString("en-KE")
const longDay = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-KE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })

/** First and last day of the month `offset` months from today's, in Nairobi. */
function monthRange(offset: number) {
  const [year, month] = nairobiDay(new Date()).split("-").map(Number)
  const first = new Date(Date.UTC(year!, month! - 1 + offset, 1))
  const last = new Date(Date.UTC(year!, month! + offset, 0))
  return {
    from: first.toISOString().slice(0, 10),
    to: last.toISOString().slice(0, 10),
    label: first.toLocaleDateString("en-KE", { month: "long", year: "numeric", timeZone: "UTC" }),
  }
}

const BAR_TONE: Record<string, string> = {
  approved: "bg-primary text-primary-foreground",
  submitted: "bg-amber-200 text-amber-950 dark:bg-amber-900 dark:text-amber-50",
  changes_requested: "bg-amber-200 text-amber-950 dark:bg-amber-900 dark:text-amber-50",
}

/** Every campaign by date, and how full each area is on each day. */
export function CampaignsCalendar() {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const [offset, setOffset] = useState(0)
  const [view, setView] = useState<"campaigns" | "areas">("campaigns")
  const [market, setMarket] = useState("")
  const [status, setStatus] = useState("")
  const [search, setSearch] = useState("")
  const [open, setOpen] = useState<{ market: CampaignMarket; day: string } | null>(null)
  const [hoursOpen, setHoursOpen] = useState(false)
  const [booking, setBooking] = useState<number | null>(null)

  const { from, to, label } = monthRange(offset)
  const days = useMemo(() => daysInRange(from, to), [from, to])
  // Under the list's key, so live updates and review decisions refresh it too.
  const query = useQuery({
    queryKey: ["ops-campaigns", "calendar", from, to],
    queryFn: () => client.campaigns.calendar(from, to),
  })
  useEffect(() => {
    if (query.isError) toast.error(formatApiError(query.error))
  }, [query.isError, query.error])

  const all = query.data?.campaigns ?? []
  const term = search.trim().toLowerCase()
  const campaigns = all.filter(
    (c) =>
      (!market || splitCampaignList(c.market).includes(market)) &&
      (!status || c.status === status) &&
      (!term || `${c.name} ${c.org_name ?? ""}`.toLowerCase().includes(term)),
  )
  const unbooked = query.data?.unbooked ?? []
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["ops-campaigns"] })

  async function book(c: OpsCalendarCampaign) {
    setBooking(c.id)
    try {
      const { plays } = await client.campaigns.bookSlots(c.id)
      toast.success(`${num(plays)} plays booked for ${c.name}`)
    } catch (e) {
      toast.error(formatApiError(e))
    } finally {
      setBooking(null)
      void refresh()
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => setOffset(offset - 1)}>
            <ChevronLeft />
          </Button>
          <h2 className="min-w-40 text-center font-medium" aria-live="polite">{label}</h2>
          <Button variant="outline" size="icon" aria-label="Next month" onClick={() => setOffset(offset + 1)}>
            <ChevronRight />
          </Button>
          {offset !== 0 ? (
            <Button variant="ghost" size="sm" onClick={() => setOffset(0)}>Today</Button>
          ) : null}
        </div>
        <div role="group" aria-label="Calendar view" className="inline-flex gap-1 rounded-lg bg-muted p-1">
          {([["campaigns", "Campaigns"], ["areas", "Area fill"]] as const).map(([value, text]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => setView(value)}
              className={cn(
                "rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors",
                view === value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {text}
            </button>
          ))}
        </div>
        <FilterSelect
          value={market}
          onChange={setMarket}
          options={CAMPAIGN_MARKETS.map((m) => ({ value: m, label: m }))}
          allLabel="All areas"
        />
        {view === "campaigns" ? (
          <>
            <FilterSelect
              value={status}
              onChange={setStatus}
              options={STATUSES.map((s) => ({ value: s, label: formatLabel(s) }))}
              allLabel="All statuses"
            />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Campaign or advertiser…"
              aria-label="Search campaign or advertiser"
              className="w-52"
            />
          </>
        ) : null}
        <Button variant="outline" className="ml-auto" onClick={() => setHoursOpen(true)}>
          <Clock data-icon="inline-start" />
          Screen hours
        </Button>
      </div>

      {unbooked.length > 0 ? (
        <section className="rounded-lg border bg-card p-4" aria-labelledby="unbooked-title">
          <h3 id="unbooked-title" className="text-sm font-medium">
            {unbooked.length} approved {unbooked.length === 1 ? "campaign has" : "campaigns have"} no space booked
          </h3>
          <p className="text-sm text-muted-foreground">
            Until you book them, their plays aren&apos;t counted and the areas look emptier than they are.
          </p>
          <ul className="mt-3 divide-y">
            {unbooked.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <Link href={`/campaigns/${c.id}`} className="min-w-0 truncate hover:underline">
                  {c.name} <span className="text-muted-foreground">· {c.org_name ?? "No advertiser"} · {c.market ?? "No area"}</span>
                </Link>
                <Button size="sm" variant="outline" loading={booking === c.id} disabled={booking != null} onClick={() => void book(c)}>
                  Book space
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {!query.data ? (
        query.isError ? (
          <div className="rounded-lg border bg-card p-6 text-sm">
            <p>The calendar didn&apos;t load.</p>
            <Button className="mt-3" size="sm" variant="outline" onClick={() => void query.refetch()}>Try again</Button>
          </div>
        ) : (
          <Skeleton className="h-96 rounded-lg" />
        )
      ) : view === "campaigns" ? (
        <Timeline campaigns={campaigns} days={days} filtered={all.length > 0} />
      ) : (
        <AreaFill
          fill={query.data.fill}
          days={days}
          markets={market ? [market as CampaignMarket] : [...CAMPAIGN_MARKETS]}
          onOpen={setOpen}
        />
      )}

      <DaySheet open={open} fill={query.data?.fill ?? []} onClose={() => setOpen(null)} />
      {hoursOpen ? <ScreenHoursDialog onClose={() => setHoursOpen(false)} onSaved={refresh} /> : null}
    </div>
  )
}

function DayHeader({ days }: { days: string[] }) {
  const today = nairobiDay(new Date())
  return days.map((day) => (
    <span
      key={day}
      className={cn(
        "border-b py-2 text-center text-xs tabular-nums text-muted-foreground",
        day === today && "font-semibold text-primary",
      )}
    >
      {Number(day.slice(8))}
    </span>
  ))
}

function Timeline({ campaigns, days, filtered }: { campaigns: OpsCalendarCampaign[]; days: string[]; filtered: boolean }) {
  if (campaigns.length === 0) {
    return (
      <p className="rounded-lg border bg-card py-10 text-center text-sm text-muted-foreground">
        {filtered ? "No campaigns match these filters." : "No campaigns run this month."}
      </p>
    )
  }
  const first = days[0]!
  const last = days[days.length - 1]!
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <div className="grid min-w-max" style={{ gridTemplateColumns: `14rem repeat(${days.length}, minmax(1.75rem, 1fr))` }}>
        <span className="sticky left-0 z-10 border-r border-b bg-card px-3 py-2 text-xs text-muted-foreground">Campaign</span>
        <DayHeader days={days} />
        {campaigns.map((c, i) => {
          const start = c.starts_on < first ? first : c.starts_on
          const end = c.ends_on > last ? last : c.ends_on
          const row = i + 2
          const summary = `${c.name}, ${formatLabel(c.status)}, ${c.starts_on} to ${c.ends_on}${c.plays ? `, ${num(c.plays)} plays` : ""}`
          return (
            <div key={c.id} className="contents">
              <div className="sticky left-0 z-10 min-w-0 border-r bg-card px-3 py-2" style={{ gridRow: row, gridColumn: 1 }}>
                <p className="truncate text-sm font-medium" title={c.name}>{c.name}</p>
                <p className="truncate text-xs text-muted-foreground">{c.org_name ?? "No advertiser"} · {c.market ?? "No area"}</p>
              </div>
              <Link
                href={`/campaigns/${c.id}`}
                title={summary}
                aria-label={summary}
                className={cn(
                  "my-2 flex min-w-0 items-center self-stretch overflow-hidden rounded-md px-2 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  BAR_TONE[c.status] ?? "bg-muted text-muted-foreground",
                )}
                style={{
                  gridRow: row,
                  gridColumn: `${flightDaysBetween(first, start) + 1} / span ${flightDaysBetween(start, end)}`,
                }}
              >
                <span className="truncate first-letter:uppercase">{formatLabel(c.status)}{c.plays ? ` · ${num(c.plays)} plays` : ""}</span>
              </Link>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Sold share of the day in one area. Null when ops hasn't entered hours for any period. */
function dayFill(cells: AreaFillCell[]) {
  const limited = cells.filter((c) => c.capacityUnits != null)
  const used = cells.reduce((sum, c) => sum + c.usedUnits, 0)
  if (limited.length === 0) return { used, share: null, oversold: false }
  const capacity = limited.reduce((sum, c) => sum + c.capacityUnits!, 0)
  const usedLimited = limited.reduce((sum, c) => sum + c.usedUnits, 0)
  return {
    used,
    share: capacity > 0 ? usedLimited / capacity : usedLimited > 0 ? 1 : 0,
    oversold: limited.some((c) => c.usedUnits > c.capacityUnits!),
  }
}

function AreaFill({
  fill,
  days,
  markets,
  onOpen,
}: {
  fill: AreaFillCell[]
  days: string[]
  markets: CampaignMarket[]
  onOpen: (cell: { market: CampaignMarket; day: string }) => void
}) {
  const byDay = useMemo(() => {
    const map = new Map<string, AreaFillCell[]>()
    for (const c of fill) map.set(`${c.market}|${c.day}`, [...(map.get(`${c.market}|${c.day}`) ?? []), c])
    return map
  }, [fill])
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-lg border bg-card">
        <div className="grid min-w-max" style={{ gridTemplateColumns: `8rem repeat(${days.length}, minmax(2.75rem, 1fr))` }}>
          <span className="sticky left-0 z-10 border-r border-b bg-card px-3 py-2 text-xs text-muted-foreground">Area</span>
          <DayHeader days={days} />
          {markets.map((market) => (
            <div key={market} className="contents">
              <span className="sticky left-0 z-10 flex items-center border-r bg-card px-3 text-sm">{market}</span>
              {days.map((day) => {
                const { used, share, oversold } = dayFill(byDay.get(`${market}|${day}`) ?? [])
                const text = oversold ? "Over" : share == null ? (used > 0 ? "·" : "–") : `${Math.round(share * 100)}%`
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => onOpen({ market, day })}
                    aria-label={`${market}, ${longDay(day)}: ${oversold ? "oversold" : share == null ? "no screen hours set" : `${text} sold`}`}
                    className={cn(
                      "m-0.5 h-10 rounded text-xs tabular-nums outline-none transition-shadow hover:ring-2 hover:ring-foreground/60 focus-visible:ring-2 focus-visible:ring-ring",
                      oversold && "font-semibold text-destructive ring-1 ring-destructive",
                    )}
                    style={{
                      background: share ? `color-mix(in oklch, var(--chart-1) ${Math.max(6, Math.round(Math.min(1, share) * 60))}%, transparent)` : "var(--chart-track)",
                    }}
                  >
                    {text}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Share of the day&apos;s space that is sold, held or in review. &ldquo;–&rdquo; means no screen hours are set, so nothing
        limits sales there yet. Select a day to see who holds it.
      </p>
    </div>
  )
}

function DaySheet({
  open,
  fill,
  onClose,
}: {
  open: { market: CampaignMarket; day: string } | null
  fill: AreaFillCell[]
  onClose: () => void
}) {
  return (
    <Sheet open={open != null} onOpenChange={(next) => !next && onClose()}>
      <SheetContent floating>
        <SheetHeader className="border-b px-5 pt-5 pb-4">
          <SheetTitle className="pr-8">{open?.market}</SheetTitle>
          <SheetDescription>{open ? longDay(open.day) : null}</SheetDescription>
        </SheetHeader>
        <div className="grid min-h-0 flex-1 content-start gap-5 overflow-y-auto px-5 py-5 text-sm">
          {DAYPARTS.map((daypart) => {
            const cell = fill.find((c) => c.market === open?.market && c.day === open?.day && c.daypart === daypart)
            if (!cell) return null
            const free = cell.capacityUnits == null ? null : cell.capacityUnits - cell.usedUnits
            return (
              <section key={daypart}>
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="font-medium">{DAYPART_LABELS[daypart]}</h3>
                  <p className={cn("tabular-nums text-muted-foreground", free != null && free < 0 && "font-medium text-destructive")}>
                    {free == null
                      ? "No screen hours set"
                      : free < 0
                        ? `Oversold by ${num(-free)} slots`
                        : `${num(free)} of ${num(cell.capacityUnits!)} slots free`}
                  </p>
                </div>
                {cell.holders.length === 0 ? (
                  <p className="mt-1 text-muted-foreground">Nothing booked.</p>
                ) : (
                  <ul className="mt-2 divide-y rounded-md border">
                    {cell.holders.map((h) => (
                      <li key={h.campaignId} className="flex items-center justify-between gap-3 px-3 py-2">
                        <Link href={`/campaigns/${h.campaignId}`} className="min-w-0 hover:underline">
                          <span className="block truncate font-medium">{h.campaignName}</span>
                          <span className="block truncate text-xs text-muted-foreground">{h.orgName ?? "No advertiser"}</span>
                        </Link>
                        <span className="shrink-0 text-right tabular-nums">
                          {num(h.plays)} plays
                          {h.held ? <StatusBadge status="paying" className="ml-2" /> : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )
          })}
          <p className="text-xs text-muted-foreground">One slot is 15 seconds, so a 30-second ad uses two for each play.</p>
        </div>
      </SheetContent>
    </Sheet>
  )
}

const cellKey = (c: { market: string; daypart: string }) => `${c.market}|${c.daypart}`

function ScreenHoursDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const client = useOpsClient()
  const query = useQuery({ queryKey: ["ops-area-capacity"], queryFn: () => client.campaigns.areaCapacity(), staleTime: 0 })
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const saved = new Map(query.data?.cells.map((c) => [cellKey(c), c.screen_hours]))
  const value = (key: string) => edits[key] ?? saved.get(key)?.toString() ?? ""

  async function save() {
    const cells: AreaCapacityDto[] = []
    for (const c of query.data?.cells ?? []) {
      const text = edits[cellKey(c)]
      if (text === undefined) continue
      const hours = text.trim() === "" ? null : Number(text)
      if (hours != null && !(hours >= 0 && hours <= 4000)) {
        toast.error(`${c.market}, ${DAYPART_LABELS[c.daypart].toLowerCase()}: enter 0 to 4,000 hours`)
        return
      }
      if (hours !== c.screen_hours) cells.push({ ...c, screen_hours: hours })
    }
    if (cells.length === 0) return onClose()
    setSaving(true)
    try {
      await client.campaigns.setAreaCapacity(cells)
      toast.success("Screen hours saved")
      onSaved()
      onClose()
    } catch (e) {
      toast.error(formatApiError(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Screen hours</DialogTitle>
          <DialogDescription>
            On a typical day, how many hours do all screens together spend in each area? 5 taxis for 2 hours each is 10.
            One hour is {capacityUnits(1)} slots for sale. Leave a box empty for no limit; 0 means nothing is for sale.
          </DialogDescription>
        </DialogHeader>
        {query.data ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th scope="col" className="py-1 pr-2 font-normal">Area</th>
                  {DAYPARTS.map((d) => <th key={d} scope="col" className="px-1 py-1 font-normal">{DAYPART_LABELS[d]}</th>)}
                </tr>
              </thead>
              <tbody>
                {CAMPAIGN_MARKETS.map((market) => (
                  <tr key={market}>
                    <th scope="row" className="py-1 pr-2 text-left font-medium whitespace-nowrap">{market}</th>
                    {DAYPARTS.map((daypart) => {
                      const key = cellKey({ market, daypart })
                      return (
                        <td key={daypart} className="p-1">
                          <Input
                            type="number"
                            inputMode="decimal"
                            min={0}
                            max={4000}
                            step={0.5}
                            value={value(key)}
                            placeholder="No limit"
                            aria-label={`${market}, ${DAYPART_LABELS[daypart]}, hours`}
                            onChange={(e) => setEdits({ ...edits, [key]: e.target.value })}
                          />
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : query.isError ? (
          <p className="text-sm text-destructive">{formatApiError(query.error)}</p>
        ) : (
          <Skeleton className="h-64" />
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button loading={saving} disabled={!query.data} onClick={() => void save()}>Save hours</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
