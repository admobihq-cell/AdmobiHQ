"use client"

import { useState } from "react"
import Link from "next/link"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { CalendarCheck, CalendarOff, Eye, Pencil, Plus } from "lucide-react"
import { toast } from "sonner"

import {
  confirmingSendsNow,
  describeChannels,
  describeHolidayAudience,
  HOLIDAY_STATE_LABELS,
  holidayIsOpen,
  holidayNote,
  holidayRepeats,
  holidayState,
  holidayTurnOnQuestion,
  nairobiDay,
  type HolidayGreetingDto,
  type HolidayListDto,
  type HolidayUpdateInput,
  type StatusTone,
} from "@workspace/ops-contracts"
import { formatApiError } from "@workspace/ops-api-client"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"
import { Button } from "@workspace/ui/components/button"
import { StatusPill } from "@workspace/ui/components/dashboard/status-pill"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Tooltip, TooltipContent, TooltipTrigger } from "@workspace/ui/components/tooltip"
import { useConfirmStep } from "@workspace/ui/hooks/use-confirm-step"

import { FlagSwitch } from "@/components/settings/platform-flags-view"
import { formatDate } from "@/lib/format"
import { useOpsClient } from "@/lib/ops-client"

import { AnnouncementPreview } from "./announcement-preview"
import { HolidayDialog, type HolidayFormValues } from "./holiday-dialog"

const QUERY_KEY = ["ops-holidays"] as const

const TONES: Record<ReturnType<typeof holidayState>, StatusTone> = {
  confirm: "warning",
  today: "good",
  planned: "neutral",
  off: "neutral",
  skipped: "neutral",
  sending: "good",
  sent: "good",
  failed: "serious",
  missed: "serious",
}

const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10)

/** Only what was changed, so someone else's edit to another field is kept. */
function changes(before: HolidayGreetingDto, after: HolidayFormValues): HolidayUpdateInput {
  return Object.fromEntries(
    Object.entries(after).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key as keyof HolidayFormValues])),
  ) as HolidayUpdateInput
}

/** The greetings of the coming 12 months: their dates, wording, and the dates ops has to confirm. */
export function HolidaysPanel() {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const today = nairobiDay(new Date())
  const holidays = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => client.holidays.list(),
    refetchInterval: (query) => (query.state.data?.items.some((h) => h.status === "sending") ? 5000 : false),
  })
  const [form, setForm] = useState<{ open: boolean; holiday: HolidayGreetingDto | null }>({ open: false, holiday: null })
  const [confirming, setConfirming] = useState<HolidayGreetingDto | null>(null)
  const [skipping, setSkipping] = useState<HolidayGreetingDto | null>(null)
  const [previewing, setPreviewing] = useState<HolidayGreetingDto | null>(null)
  const skipStep = useConfirmStep()

  // After a failure too: someone else may have changed it, or it may have started sending.
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: QUERY_KEY })
    void queryClient.invalidateQueries({ queryKey: ["ops-announcements"] })
  }
  const onError = (e: unknown) => toast.error(formatApiError(e))

  const save = useMutation({
    mutationFn: async (values: HolidayFormValues) => {
      if (!form.holiday) return client.holidays.create(values)
      const body = changes(form.holiday, values)
      return Object.keys(body).length > 0 ? client.holidays.update(form.holiday.id, body) : form.holiday
    },
    onSuccess: () => {
      toast.success(form.holiday ? "Greeting saved" : "Holiday added")
      setForm((now) => ({ ...now, open: false }))
    },
    onSettled: refresh,
  })
  const openForm = (holiday: HolidayGreetingDto | null) => {
    save.reset()
    setForm({ open: true, holiday })
  }
  const skip = useMutation({
    mutationFn: (h: HolidayGreetingDto) => client.holidays.skip(h.id),
    onSuccess: (h) => toast.success(`${h.name} is skipped this year`),
    onError,
    onSettled: () => {
      setSkipping(null)
      refresh()
    },
  })

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Greetings that go out by themselves soon after 8 am on the day, to advertisers and drivers. Turn off any you don&apos;t
          want. Wording you change is kept for next year.
        </p>
        <Button size="sm" onClick={() => openForm(null)}>
          <Plus data-icon="inline-start" />
          Add a holiday
        </Button>
      </div>

      {holidays.data && !holidays.data.greetings_on ? (
        <p className="rounded-lg border bg-muted/40 px-4 py-3 text-sm">
          Holiday greetings are switched off, so nothing goes out until an admin turns them on in{" "}
          <Link href="/settings/flags" className="font-medium underline underline-offset-2">
            Flags
          </Link>
          . The switches below are still saved.
        </p>
      ) : null}
      {holidays.data?.to_add.map((h) => (
        <p key={`${h.name} ${h.date}`} className="rounded-lg border bg-muted/40 px-4 py-3 text-sm">
          {h.name} also falls around {formatDate(h.date)}, for the second time that year. Add it with Add a holiday, once the date is
          announced.
        </p>
      ))}

      <div className="overflow-hidden rounded-lg border bg-card">
        {holidays.isPending ? (
          <div className="flex flex-col gap-2 p-4">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : !holidays.data ? (
          <div className="flex h-32 flex-col items-center justify-center gap-2 text-center">
            <p className="text-sm font-medium">Couldn&apos;t load holidays.</p>
            <Button variant="outline" size="sm" onClick={() => void holidays.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <ul className="divide-y">
            {holidays.data.items.map((h) => (
              <HolidayRow
                key={h.id}
                holiday={h}
                today={today}
                greetingsOn={holidays.data.greetings_on}
                onSettled={refresh}
                onConfirm={() => setConfirming(h)}
                onPreview={() => setPreviewing(h)}
                onEdit={() => openForm(h)}
                onSkip={() => setSkipping(h)}
              />
            ))}
          </ul>
        )}
      </div>

      <HolidayDialog
        open={form.open}
        onOpenChange={(open) => setForm((now) => ({ ...now, open }))}
        holiday={form.holiday}
        days={{ min: addDays(today, 1), max: addDays(today, 364) }}
        saving={save.isPending}
        error={save.isError ? formatApiError(save.error) : null}
        onSubmit={(values) => save.mutate(values)}
      />

      {confirming ? (
        <ConfirmDateDialog holiday={confirming} greetingsOn={holidays.data?.greetings_on ?? false} onClose={() => setConfirming(null)} onSettled={refresh} />
      ) : null}
      {previewing ? <PreviewDialog holiday={previewing} onClose={() => setPreviewing(null)} /> : null}

      <AlertDialog open={skipping !== null} onOpenChange={(open) => !open && !skip.isPending && setSkipping(null)}>
        <AlertDialogContent {...skipStep.contentProps}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Skip {skipping?.name} {skipping?.year}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              No greeting goes out {!skipping?.repeats_yearly ? "for it" : "this year. Next year's is planned as usual"}. You
              can&apos;t undo this.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={skip.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={skip.isPending}
              onClick={(e) => {
                e.preventDefault()
                if (skipping && !skipStep.tooSoon()) skip.mutate(skipping)
              }}
            >
              {skip.isPending ? "Skipping…" : "Skip"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function HolidayRow({
  holiday: h,
  today,
  greetingsOn,
  onSettled,
  onConfirm,
  onPreview,
  onEdit,
  onSkip,
}: {
  holiday: HolidayGreetingDto
  today: string
  greetingsOn: boolean
  onSettled: () => void
  onConfirm: () => void
  onPreview: () => void
  onEdit: () => void
  onSkip: () => void
}) {
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const step = useConfirmStep()
  const [question, setQuestion] = useState<string | null>(null)
  const change = useMutation({
    mutationFn: (next: Pick<HolidayUpdateInput, "enabled" | "repeats_yearly">) => client.holidays.update(h.id, next),
    onSuccess: (saved) => {
      queryClient.setQueryData<HolidayListDto>(QUERY_KEY, (now) => now && { ...now, items: now.items.map((i) => (i.id === saved.id ? saved : i)) })
    },
    onSettled: () => {
      setQuestion(null)
      onSettled()
    },
  })
  const enabled = (change.isPending ? change.variables.enabled : undefined) ?? h.enabled
  const flip = () => {
    const ask = holidayTurnOnQuestion(h, greetingsOn, new Date())
    if (ask) setQuestion(ask)
    else change.mutate({ enabled: !h.enabled })
  }
  const repeats = holidayRepeats(h)
  const state = holidayState(h, today)
  const open = holidayIsOpen(h, today)
  const note = holidayNote(h, today)
  const actions = [
    { label: "Preview", Icon: Eye, onClick: onPreview },
    { label: "Edit", Icon: Pencil, onClick: onEdit },
    { label: "Skip this year", Icon: CalendarOff, onClick: onSkip },
  ]
  return (
    <li className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-sm font-medium break-words">{h.name}</span>
          <StatusPill tone={TONES[state]}>{HOLIDAY_STATE_LABELS[state]}</StatusPill>
        </div>
        <p className="mt-0.5 text-sm text-muted-foreground">
          <span className="text-foreground tabular-nums">
            {state === "confirm" || (state === "off" && h.needs_confirmation && !h.date_confirmed) ? "About " : ""}
            {formatDate(h.date)}
          </span>
          {" · "}
          {describeHolidayAudience(h.audiences)} · {describeChannels(h.channels)}
          {repeats ? ` · ${repeats}` : ""}
        </p>
        {note ? <p className="mt-1 text-xs text-muted-foreground">{note}</p> : null}
        {change.isError ? (
          <p role="alert" className="mt-1 text-xs text-destructive">
            That wasn&apos;t saved. {formatApiError(change.error)}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-1 sm:justify-end">
        {open && h.needs_confirmation ? (
          <Button size="sm" variant={state === "confirm" ? "default" : "outline"} className="mr-1" onClick={onConfirm}>
            <CalendarCheck data-icon="inline-start" />
            {h.date_confirmed ? "Change date" : "Confirm date"}
          </Button>
        ) : null}
        {open
          ? actions.map(({ label, Icon, onClick }) => (
              <Tooltip key={label}>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={`${label}: ${h.name}`} onClick={onClick}>
                    <Icon />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{label}</TooltipContent>
              </Tooltip>
            ))
          : null}
        {!open && repeats ? (
          <Button variant="outline" size="sm" disabled={change.isPending} onClick={() => change.mutate({ repeats_yearly: !h.repeats_yearly })}>
            {h.repeats_yearly ? "Stop repeating" : "Repeat every year"}
          </Button>
        ) : null}
        <div className="ml-auto flex pl-2 sm:ml-0">
          <FlagSwitch checked={enabled} disabled={!open || change.isPending} onChange={flip} label={`Send the ${h.name} ${h.year} greeting`} />
        </div>
      </div>

      <AlertDialog open={question !== null} onOpenChange={(next) => !next && !change.isPending && setQuestion(null)}>
        <AlertDialogContent {...step.contentProps}>
          <AlertDialogHeader>
            <AlertDialogTitle>Turn on {h.name}?</AlertDialogTitle>
            <AlertDialogDescription>{question}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={change.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={change.isPending}
              onClick={(e) => {
                e.preventDefault()
                if (!step.tooSoon()) change.mutate({ enabled: true })
              }}
            >
              {change.isPending ? "Turning on…" : "Turn on"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  )
}

/** Confirming today sends to everyone at once, except in the night, so the dialog says so and the button does too. */
function ConfirmDateDialog({
  holiday: h,
  greetingsOn,
  onClose,
  onSettled,
}: {
  holiday: HolidayGreetingDto
  greetingsOn: boolean
  onClose: () => void
  onSettled: () => void
}) {
  const client = useOpsClient()
  const step = useConfirmStep()
  const range = h.confirm_range
  const [openedAt, setOpenedAt] = useState(() => new Date())
  const [date, setDate] = useState(() => (range && h.date < range.min ? range.min : h.date))
  const sendsNow = confirmingSendsNow(h, date, greetingsOn, openedAt)
  const valid = range !== null && date >= range.min && date <= range.max

  const confirm = useMutation({
    mutationFn: () => client.holidays.confirmDate(h.id, { date }),
    onSuccess: (saved) => {
      toast.success(saved.status === "sending" || saved.status === "sent" ? `The ${h.name} greeting is going out` : `${h.name} is set for ${formatDate(saved.date)}`)
      onClose()
    },
    onError: (e) => toast.error(formatApiError(e)),
    onSettled,
  })

  return (
    <AlertDialog open onOpenChange={(open) => !open && !confirm.isPending && onClose()}>
      <AlertDialogContent {...step.contentProps}>
        <AlertDialogHeader>
          <AlertDialogTitle>When is {h.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {h.date_confirmed ? "It is set for" : "We expect it on"} {formatDate(h.date)}. Check the announced date before you confirm.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="holiday-confirm-date">Date</Label>
          <Input
            id="holiday-confirm-date"
            type="date"
            min={range?.min}
            max={range?.max}
            value={date}
            disabled={confirm.isPending}
            onChange={(e) => {
              setDate(e.target.value)
              // The button may now mean something else.
              step.arm()
            }}
          />
          <p className="text-sm" aria-live="polite">
            {!valid && range ? (
              <span className="text-destructive">
                Choose a day from {formatDate(range.min)} to {formatDate(range.max)}.
              </span>
            ) : sendsNow ? (
              <span className="font-medium">
                That is today, so the greeting goes to {describeHolidayAudience(h.audiences).toLowerCase()} as soon as you confirm. It can&apos;t be called back.
              </span>
            ) : (
              <span className="text-muted-foreground">
                {!greetingsOn
                  ? "Holiday greetings are switched off, so nothing is sent until they are turned on."
                  : !h.enabled
                    ? "This greeting is off, so nothing is sent unless you turn it on."
                    : "The greeting goes out soon after 8 am that day."}
              </span>
            )}
          </p>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={confirm.isPending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={!valid || confirm.isPending}
            onClick={(e) => {
              e.preventDefault()
              const now = new Date()
              // Midnight or 8 am passed while this was open: show what confirming means now, and ask again.
              if (nairobiDay(now) !== nairobiDay(openedAt) || confirmingSendsNow(h, date, greetingsOn, now) !== sendsNow) {
                setOpenedAt(now)
                step.arm()
                return
              }
              if (!step.tooSoon()) confirm.mutate()
            }}
          >
            {confirm.isPending ? "Confirming…" : sendsNow ? "Confirm and send now" : "Confirm date"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function PreviewDialog({ holiday: h, onClose }: { holiday: HolidayGreetingDto; onClose: () => void }) {
  const client = useOpsClient()
  const preview = useQuery({
    queryKey: [...QUERY_KEY, "preview", h.id, h.updated_at],
    queryFn: () => client.holidays.preview(h.id),
    staleTime: 0,
  })
  const count = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? "" : "s"}`
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {h.name} {h.year}
          </DialogTitle>
          <DialogDescription aria-live="polite">
            {preview.data
              ? `Would reach ${h.audiences
                  .map((a) => (a === "customer" ? count(preview.data.people.customer, "advertiser") : count(preview.data.people.driver, "driver")))
                  .join(" and ")} today.`
              : preview.isError
                ? "Couldn't count who this reaches."
                : "Counting who this reaches…"}
          </DialogDescription>
        </DialogHeader>
        <AnnouncementPreview title={h.title} body={h.body} imageUrl={h.image_url} imageAlt={h.image_alt} targetApps={h.audiences} />
        {preview.data?.emails_held ? (
          <p role="alert" className="text-sm text-destructive">
            Emails can&apos;t go out yet: UNSUBSCRIBE_SECRET isn&apos;t set on the server. Ask whoever runs it to add it.
          </p>
        ) : null}
        {preview.isError ? (
          <Button variant="outline" size="sm" className="self-start" onClick={() => void preview.refetch()}>
            Try again
          </Button>
        ) : preview.data?.email_html ? (
          <div className="flex min-w-0 flex-col gap-1.5">
            <p className="text-sm font-medium">Email: {h.email_subject}</p>
            <iframe title="Email preview" sandbox="" srcDoc={preview.data.email_html} className="h-[26rem] w-full rounded-lg border bg-white" />
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
