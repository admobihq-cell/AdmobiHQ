import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, Card, Divided, InfoRow, LoadError, Notice, Screen, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import {
  HOLIDAY_STATE_LABELS,
  NOTIFICATION_AUDIENCES,
  confirmingSendsNow,
  describeHolidayAudience,
  formatDate,
  holidayIsOpen,
  holidayNote,
  holidayRepeats,
  holidayState,
  nairobiDay,
  type HolidayGreetingDto,
  type HolidayUpdateInput,
  type NotificationAudience,
  type OutreachChannel,
  type PickedPicture,
} from "@workspace/ops-contracts"
import { SECOND_PRESS_MS } from "@workspace/ops-contracts/campaign-change-format"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useRef, useState } from "react"
import { View } from "react-native"

import { AnnouncementPreview } from "@/components/announcements/announcement-preview"
import { CheckRow } from "@/components/announcements/check-row"
import { EmailPreview } from "@/components/announcements/email-preview"
import { ChannelRows, MessageFields, messageProblem, type Message } from "@/components/announcements/message-fields"
import { PictureField } from "@/components/announcements/picture-field"
import { SkeletonFormRecord } from "@/components/app/skeleton"
import { Field, Label } from "@/components/ui"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DateField } from "@/components/ui/date-field"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { HOLIDAYS_KEY, holidaysQuery } from "@/lib/use-holidays"
import { useLeaveGuard } from "@/lib/use-leave-guard"

const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10)

/** Adds a holiday (`/new`), or confirms, changes or skips one greeting. */
export default function HolidayScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const isNew = id === "new"
  const holidays = useQuery({ ...holidaysQuery(useOpsClient()), enabled: !isNew })
  const holiday = holidays.data?.items.find((h) => String(h.id) === id)
  usePageHeader(isNew ? "Add a holiday" : (holiday?.name ?? "Holiday"))
  if (isNew) return <HolidayForm holiday={null} />
  if (holiday) {
    return holidayIsOpen(holiday, nairobiDay(new Date())) ? (
      <HolidayForm key={id} holiday={holiday} greetingsOn={holidays.data?.greetings_on} />
    ) : (
      <ClosedHoliday holiday={holiday} />
    )
  }
  if (holidays.isPending) return <SkeletonFormRecord />
  return (
    <Screen>
      {holidays.isError ? (
        <LoadError message={formatOpsError(holidays.error, API_URL)} onRetry={() => void holidays.refetch()} />
      ) : (
        <LoadError message="This holiday is no longer on the list." />
      )}
    </Screen>
  )
}

/** Sent, sending, skipped or missed: nothing here can change but whether it comes back next year. */
function ClosedHoliday({ holiday: h }: { holiday: HolidayGreetingDto }) {
  const today = nairobiDay(new Date())
  const note = holidayNote(h, today)
  const repeats = holidayRepeats(h)
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const change = useMutation({
    mutationFn: () => client.holidays.update(h.id, { repeats_yearly: !h.repeats_yearly }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: HOLIDAYS_KEY }),
  })
  return (
    <Screen>
      {change.isError ? <Notice title={formatOpsError(change.error, API_URL)} /> : null}
      {note ? <Notice tone="neutral" title={note} /> : null}
      <Card flush>
        <Divided>
          <InfoRow label="Status" value={HOLIDAY_STATE_LABELS[holidayState(h, today)]} />
          <InfoRow label="Date" value={formatDate(h.date)} />
          <InfoRow label="Who gets it" value={describeHolidayAudience(h.audiences)} />
          {repeats ? <InfoRow label="Repeats" value={repeats} /> : null}
        </Divided>
      </Card>
      <AnnouncementPreview title={h.title} body={h.body} imageUri={h.image_url} imageAlt={h.image_alt} targetApps={h.audiences} />
      {repeats ? (
        <Button sends kind="secondary" label={h.repeats_yearly ? "Stop repeating" : "Repeat every year"} loading={change.isPending} disabled={change.isPending} onPress={() => change.mutate()} />
      ) : null}
    </Screen>
  )
}

type Ask = "date" | "skip"

function HolidayForm({ holiday, greetingsOn = false }: { holiday: HolidayGreetingDto | null; greetingsOn?: boolean }) {
  const ui = useUi()
  const client = useOpsClient()
  const router = useRouter()
  const queryClient = useQueryClient()
  // What the form started from: only what differs from it is sent, so someone else's edit to another field is kept.
  const [before] = useState(holiday)
  const own = !before || before.holiday_key.startsWith("custom_")
  const [name, setName] = useState(before?.name ?? "")
  const [date, setDate] = useState(before?.date ?? "")
  const [repeats, setRepeats] = useState(before?.repeats_yearly ?? false)
  const [audiences, setAudiences] = useState<NotificationAudience[]>(before?.audiences ?? [...NOTIFICATION_AUDIENCES])
  const [channels, setChannels] = useState<OutreachChannel[]>(before?.channels ?? ["in_app", "push"])
  const [message, setMessage] = useState<Message>({
    title: before?.title ?? "",
    body: before?.body ?? "",
    email_subject: before?.email_subject ?? "",
    email_body: before?.email_body ?? "",
  })
  const [picture, setPicture] = useState<PickedPicture | null>(before?.image_url ? { url: before.image_url, alt: before.image_alt } : null)
  const [touched, setTouched] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [asking, setAsking] = useState<Ask | null>(null)
  const askedAt = useRef(0)
  const allowLeaving = useLeaveGuard(touched)

  const today = nairobiDay(new Date())
  const range = holiday?.confirm_range ?? null
  const [day, setDay] = useState(range && holiday && holiday.date < range.min ? range.min : (holiday?.date ?? ""))
  const dayFits = range !== null && day >= range.min && day <= range.max
  const sendsNow = holiday !== null && confirmingSendsNow(holiday, day, greetingsOn, new Date())
  const sendsNowWhenAsked = useRef(false)
  const email = channels.includes("email")

  const edit =
    <A,>(apply: (next: A) => void) =>
    (next: A) => {
      setTouched(true)
      setProblem(null)
      apply(next)
    }
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: HOLIDAYS_KEY })
    void queryClient.invalidateQueries({ queryKey: ["announcements", "list"] })
  }
  const failed = (error: unknown) => {
    setAsking(null)
    setProblem(formatOpsError(error, API_URL))
  }
  const leave = () => {
    allowLeaving()
    router.back()
  }

  const save = useMutation({
    mutationFn: async () => {
      const values = {
        ...(own ? { name: name.trim(), date, repeats_yearly: repeats } : {}),
        audiences,
        channels,
        title: message.title.trim(),
        body: message.body.trim(),
        email_subject: message.email_subject.trim() || null,
        email_body: message.email_body.trim() || null,
        image_url: picture?.url ?? null,
      }
      if (!before) return client.holidays.create({ ...values, name: name.trim(), date })
      const changed = Object.fromEntries(
        Object.entries(values).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key as keyof HolidayGreetingDto])),
      ) as HolidayUpdateInput
      return Object.keys(changed).length > 0 ? client.holidays.update(before.id, changed) : before
    },
    onSuccess: leave,
    onError: failed,
    onSettled: refresh,
  })
  const confirm = useMutation({
    mutationFn: () => client.holidays.confirmDate(before!.id, { date: day }),
    onSuccess: () => setAsking(null),
    onError: failed,
    onSettled: refresh,
  })
  const skip = useMutation({ mutationFn: () => client.holidays.skip(before!.id), onSuccess: leave, onError: failed, onSettled: refresh })
  const busy = save.isPending || confirm.isPending || skip.isPending

  const submit = () => {
    const found =
      own && !name.trim()
        ? "Give the holiday a name."
        : own && !date
          ? "Choose the date."
          : audiences.length === 0
            ? "Choose who gets it."
            : channels.length === 0
              ? "Choose at least one way to send it."
              : messageProblem(message, email)
    setProblem(found)
    if (!found && !busy) save.mutate()
  }
  const ask = (next: Ask) => {
    setProblem(null)
    askedAt.current = Date.now()
    sendsNowWhenAsked.current = sendsNow
    setAsking(next)
  }
  const answer = () => {
    // A quick second tap on the button that opened this lands here.
    if (busy || Date.now() - askedAt.current < SECOND_PRESS_MS) return
    if (asking === "skip") return skip.mutate()
    // Midnight or 8 am passed while this was open, so confirming may mean something else now.
    if (nairobiDay(new Date()) !== today || sendsNow !== sendsNowWhenAsked.current || confirmingSendsNow(holiday!, day, greetingsOn, new Date()) !== sendsNow) return setAsking(null)
    confirm.mutate()
  }

  const note = holiday ? holidayNote(holiday, today) : null
  const who = describeHolidayAudience(holiday?.audiences ?? audiences).toLowerCase()

  return (
    <>
      <Screen
        footer={
          <View style={{ flex: 1, gap: 10 }}>
            {problem ? <Notice title={problem} /> : null}
            <Button sends label={before ? "Save changes" : "Add holiday"} loading={save.isPending} disabled={busy} onPress={submit} />
          </View>
        }
      >
        {note ? <Notice tone="neutral" icon="calendar" title={note} /> : null}

        {holiday?.needs_confirmation ? (
          <Card style={{ gap: 12 }}>
            <Text style={typeScale.row}>{holiday.date_confirmed ? `Set for ${formatDate(holiday.date)}` : `Expected about ${formatDate(holiday.date)}`}</Text>
            <DateField
              label="Announced date"
              value={day}
              min={range?.min}
              onChange={setDay}
              disabled={busy}
              error={range && !dayFits ? `Choose a day from ${formatDate(range.min)} to ${formatDate(range.max)}.` : undefined}
            />
            <Button
              kind="secondary"
              label={holiday.date_confirmed ? "Change date" : "Confirm date"}
              disabled={busy || !dayFits || touched}
              onPress={() => ask("date")}
            />
            {touched ? <Text style={{ ...typeScale.meta, color: ui.muted }}>Save your changes before you confirm the date.</Text> : null}
          </Card>
        ) : null}

        {own ? (
          <>
            <View>
              <Label>Name</Label>
              <Field value={name} onChangeText={edit(setName)} placeholder="Founders' Day" accessibilityLabel="Name" autoCapitalize="words" maxLength={80} editable={!busy} />
            </View>
            <DateField label="Date" value={date} min={addDays(today, 1)} onChange={edit(setDate)} disabled={busy} />
            <Card flush>
              <CheckRow
                label="Repeat every year"
                detail={
                  date.endsWith("-02-29")
                    ? "Next year's greeting is the same. It goes on 28 February when there is no 29th."
                    : "Next year's greeting is the same, on the same day and month."
                }
                checked={repeats}
                disabled={busy}
                onPress={() => edit(setRepeats)(!repeats)}
              />
            </Card>
          </>
        ) : null}

        <View>
          <Label>Who gets it</Label>
          <Card flush>
            <Divided>
              {NOTIFICATION_AUDIENCES.map((audience) => (
                <CheckRow
                  key={audience}
                  label={describeHolidayAudience([audience])}
                  checked={audiences.includes(audience)}
                  disabled={busy}
                  onPress={() => edit(setAudiences)(NOTIFICATION_AUDIENCES.filter((a) => (a === audience ? !audiences.includes(a) : audiences.includes(a))))}
                />
              ))}
            </Divided>
          </Card>
        </View>
        <View>
          <Label>Send by</Label>
          <Card flush>
            <Divided>{ChannelRows({ value: channels, onChange: edit(setChannels), disabled: busy, pushHint: "On phones with either app" })}</Divided>
          </Card>
        </View>
        <MessageFields value={message} onChange={edit(setMessage)} email={email} disabled={busy} />
        <PictureField value={picture} onChange={edit(setPicture)} disabled={busy} />
        <AnnouncementPreview title={message.title} body={message.body} imageUri={picture?.url} imageAlt={picture?.alt} targetApps={audiences} />
        {before ? <Reach holiday={before} /> : null}
        {before ? <Button kind="text" label="Skip this year" disabled={busy} onPress={() => ask("skip")} /> : null}
      </Screen>
      <ConfirmDialog
        sends
        visible={asking === "date"}
        title={sendsNow ? "Send the greeting now?" : `Set ${holiday?.name} for ${formatDate(day)}?`}
        message={
          sendsNow
            ? `${formatDate(day)} is today, so the greeting goes to ${who} as soon as you confirm. It can't be called back.`
            : !greetingsOn
              ? "Holiday greetings are switched off, so nothing is sent until they are turned on."
              : !holiday?.enabled
                ? "This greeting is off, so nothing is sent unless you turn it on."
                : `The greeting goes to ${who} soon after 8 am that day.`
        }
        confirmLabel={confirm.isPending ? "Confirming…" : sendsNow ? "Confirm and send now" : "Confirm date"}
        onConfirm={answer}
        onCancel={() => {
          if (!confirm.isPending) setAsking(null)
        }}
      />
      <ConfirmDialog
        sends
        visible={asking === "skip"}
        title={`Skip ${before?.name} ${before?.year}?`}
        message={!before?.repeats_yearly ? "No greeting goes out for it. You can't undo this." : "No greeting goes out this year. Next year's is planned as usual. You can't undo this."}
        confirmLabel={skip.isPending ? "Skipping…" : "Skip"}
        destructive
        onConfirm={answer}
        onCancel={() => {
          if (!skip.isPending) setAsking(null)
        }}
      />
    </>
  )
}

/** How many people the saved greeting would reach, and its email. Counting looks everyone up, so only when asked. */
function Reach({ holiday }: { holiday: HolidayGreetingDto }) {
  const ui = useUi()
  const client = useOpsClient()
  const [asked, setAsked] = useState(false)
  const [reading, setReading] = useState(false)
  const preview = useQuery({
    queryKey: [...HOLIDAYS_KEY, "preview", holiday.id, holiday.updated_at],
    queryFn: () => client.holidays.preview(holiday.id),
    enabled: asked,
  })
  const people = preview.data?.people
  if (!asked || preview.isError) {
    return (
      <View style={{ gap: 8 }}>
        {preview.isError ? <Text style={{ ...typeScale.meta, color: ui.muted }}>Couldn&apos;t check who this reaches.</Text> : null}
        <Button
          kind="secondary"
          label={preview.isError ? "Try again" : "See who gets it and the email"}
          loading={preview.isFetching}
          onPress={() => {
            setAsked(true)
            if (asked) void preview.refetch()
          }}
        />
      </View>
    )
  }
  const email = preview.data?.email_html
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ ...typeScale.meta, color: ui.muted }}>
        {people
          ? `As saved, it would reach ${holiday.audiences
              .map((a) => (a === "customer" ? `${people.customer.toLocaleString()} advertiser${people.customer === 1 ? "" : "s"}` : `${people.driver.toLocaleString()} driver${people.driver === 1 ? "" : "s"}`))
              .join(" and ")} today.${
              preview.data?.emails_held ? " Emails can't go out yet: UNSUBSCRIBE_SECRET isn't set on the server." : ""
            }`
          : "Checking who this reaches…"}
      </Text>
      {email ? <Button kind="secondary" label="See the full email" onPress={() => setReading(true)} /> : null}
      {email && reading ? <EmailPreview subject={holiday.email_subject ?? holiday.title} html={email} onClose={() => setReading(false)} /> : null}
    </View>
  )
}
