"use client"

import { useState } from "react"

import {
  describeHolidayAudience,
  findUnknownPlaceholders,
  NOTIFICATION_AUDIENCES,
  OUTREACH_BODY_MAX,
  OUTREACH_TITLE_MAX,
  type HolidayCreateInput,
  type HolidayGreetingDto,
  type NotificationAudience,
  type OutreachChannel,
  type PickedPicture,
} from "@workspace/ops-contracts"

import { Button } from "@workspace/ui/components/button"
import { Checkbox } from "@workspace/ui/components/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { Textarea } from "@workspace/ui/components/textarea"

import { AnnouncementPreview } from "./announcement-preview"
import { ChannelPicker, CharCount, PlaceholderChips, useTokenInsertion } from "./outreach-fields"
import { PictureField } from "./picture-field"

/** Whether it is on is a switch in the list. */
export type HolidayFormValues = Omit<Required<HolidayCreateInput>, "enabled">

type Form = {
  name: string
  date: string
  repeats_yearly: boolean
  channels: OutreachChannel[]
  audiences: NotificationAudience[]
  title: string
  body: string
  email_subject: string
  email_body: string
  picture: PickedPicture | null
}

const initial = (h: HolidayGreetingDto | null): Form => ({
  name: h?.name ?? "",
  date: h?.date ?? "",
  repeats_yearly: h?.repeats_yearly ?? false,
  channels: h?.channels ?? ["in_app", "push"],
  audiences: h?.audiences ?? [...NOTIFICATION_AUDIENCES],
  title: h?.title ?? "",
  body: h?.body ?? "",
  email_subject: h?.email_subject ?? "",
  email_body: h?.email_body ?? "",
  picture: h?.image_url ? { url: h.image_url, alt: h.image_alt } : null,
})

const CHECK_CARD =
  "flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 transition-colors hover:bg-muted/50 has-data-checked:border-primary/60 has-data-checked:bg-primary/5"

/** Adds a holiday (`null`) or changes a greeting that hasn't gone out. */
export function HolidayDialog({
  open,
  onOpenChange,
  ...form
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  holiday: HolidayGreetingDto | null
  /** The days a holiday the team adds can fall on. */
  days: { min: string; max: string }
  saving: boolean
  /** Why the last save failed. */
  error: string | null
  onSubmit: (values: HolidayFormValues) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        {/* The content unmounts when the dialog closes, so the form starts fresh on every open. */}
        <HolidayForm {...form} onCancel={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function HolidayForm({
  holiday,
  days,
  saving,
  error,
  onSubmit,
  onCancel,
}: {
  holiday: HolidayGreetingDto | null
  days: { min: string; max: string }
  saving: boolean
  error: string | null
  onSubmit: (values: HolidayFormValues) => void
  onCancel: () => void
}) {
  const [values, setValues] = useState(() => initial(holiday))
  const set =
    <K extends keyof Form>(key: K) =>
    (next: Form[K]) =>
      setValues((current) => ({ ...current, [key]: next }))
  const own = !holiday || holiday.holiday_key.startsWith("custom_")
  const email = values.channels.includes("email")

  const tokens = useTokenInsertion(
    [
      { name: "title", value: values.title, set: set("title"), max: OUTREACH_TITLE_MAX },
      { name: "body", value: values.body, set: set("body"), max: OUTREACH_BODY_MAX },
      ...(email
        ? [
            { name: "email_subject", value: values.email_subject, set: set("email_subject"), max: 150 },
            { name: "email_body", value: values.email_body, set: set("email_body"), max: 5000 },
          ]
        : []),
    ],
    "body",
  )
  const unknown = findUnknownPlaceholders([values.title, values.body, values.email_subject, values.email_body].join("\n"))
  const filled = [values.name, values.date, values.title, values.body, ...(email ? [values.email_subject, values.email_body] : [])].every((v) => v.trim() !== "")
  const canSubmit = !saving && filled && unknown.length === 0 && values.channels.length > 0 && values.audiences.length > 0

  return (
    <>
      <DialogHeader>
        <DialogTitle>{holiday ? `${holiday.name} ${holiday.year}` : "Add a holiday"}</DialogTitle>
        <DialogDescription>
          {own
            ? "Everyone you choose gets this greeting once, soon after 8 am on the day."
            : "Everyone you choose gets this greeting once, soon after 8 am on the day. Your changes are kept for next year."}
        </DialogDescription>
      </DialogHeader>

      <form
        className="flex flex-col gap-6"
        onSubmit={(e) => {
          e.preventDefault()
          if (!canSubmit) return
          const { picture, ...rest } = values
          onSubmit({
            ...rest,
            name: values.name.trim(),
            title: values.title.trim(),
            body: values.body.trim(),
            email_subject: values.email_subject.trim() || null,
            email_body: values.email_body.trim() || null,
            image_url: picture?.url ?? null,
          })
        }}
      >
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_17rem] md:gap-8">
          <div className="flex min-w-0 flex-col gap-5">
            {own ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="holiday-name">Name</Label>
                  <Input id="holiday-name" value={values.name} onChange={(e) => set("name")(e.target.value)} maxLength={80} required />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="holiday-date">Date</Label>
                  <Input id="holiday-date" type="date" min={days.min} max={days.max} value={values.date} onChange={(e) => set("date")(e.target.value)} required />
                </div>
              </div>
            ) : null}

            {own ? (
              <label className={CHECK_CARD}>
                <Checkbox checked={values.repeats_yearly} onCheckedChange={(next) => set("repeats_yearly")(next === true)} />
                <span>
                  <span className="block text-sm font-medium">Repeat every year</span>
                  <span className="block text-xs text-muted-foreground">
                    {values.date.endsWith("-02-29")
                      ? "Next year's greeting is the same. It goes on 28 February when there is no 29th."
                      : "Next year's greeting is the same, on the same day and month."}
                  </span>
                </span>
              </label>
            ) : null}

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">Who gets it</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {NOTIFICATION_AUDIENCES.map((audience) => (
                  <label key={audience} className={CHECK_CARD}>
                    <Checkbox
                      checked={values.audiences.includes(audience)}
                      onCheckedChange={(next) =>
                        set("audiences")(NOTIFICATION_AUDIENCES.filter((a) => (a === audience ? next === true : values.audiences.includes(a))))
                      }
                    />
                    <span className="text-sm font-medium">{describeHolidayAudience([audience])}</span>
                  </label>
                ))}
              </div>
              {values.audiences.length === 0 ? <p className="text-xs text-destructive">Choose who gets it.</p> : null}
            </fieldset>

            <ChannelPicker value={values.channels} onChange={set("channels")} pushHint="Both mobile apps" />

            <div className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <Label htmlFor="holiday-title">Notification title</Label>
                <CharCount value={values.title} max={OUTREACH_TITLE_MAX} />
              </div>
              <Input
                id="holiday-title"
                ref={tokens.ref("title")}
                value={values.title}
                onChange={(e) => set("title")(e.target.value)}
                onFocus={tokens.focus("title")}
                maxLength={OUTREACH_TITLE_MAX}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <Label htmlFor="holiday-body">Notification message</Label>
                <CharCount value={values.body} max={OUTREACH_BODY_MAX} />
              </div>
              <Textarea
                id="holiday-body"
                ref={tokens.ref("body")}
                value={values.body}
                onChange={(e) => set("body")(e.target.value)}
                onFocus={tokens.focus("body")}
                maxLength={OUTREACH_BODY_MAX}
                rows={3}
                required
              />
            </div>

            {email ? (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="holiday-email-subject">Email subject</Label>
                  <Input
                    id="holiday-email-subject"
                    ref={tokens.ref("email_subject")}
                    value={values.email_subject}
                    onChange={(e) => set("email_subject")(e.target.value)}
                    onFocus={tokens.focus("email_subject")}
                    maxLength={150}
                    required
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="holiday-email-body">Email</Label>
                  <Textarea
                    id="holiday-email-body"
                    ref={tokens.ref("email_body")}
                    value={values.email_body}
                    onChange={(e) => set("email_body")(e.target.value)}
                    onFocus={tokens.focus("email_body")}
                    maxLength={5000}
                    rows={7}
                    aria-describedby="holiday-email-hint"
                    required
                  />
                  <p id="holiday-email-hint" className="text-xs text-muted-foreground">
                    Leave a blank line between paragraphs.
                  </p>
                </div>
              </>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <PlaceholderChips onInsert={tokens.insert} />
              <p className="text-xs text-muted-foreground">Drivers have no organisation, so that part stays empty for them.</p>
              {unknown.length > 0 ? (
                <p role="alert" className="text-xs text-destructive">
                  {unknown.join(", ")} won&apos;t be filled in. Use {"{{first_name}}"} or {"{{org_name}}"}.
                </p>
              ) : null}
            </div>
            <PictureField value={values.picture} onChange={set("picture")} disabled={saving} />
          </div>

          <div className="md:sticky md:top-0 md:self-start">
            <AnnouncementPreview title={values.title} body={values.body} imageUrl={values.picture?.url} imageAlt={values.picture?.alt} targetApps={values.audiences} />
          </div>
        </div>

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" disabled={!canSubmit} loading={saving} loadingText="Saving…">
            {holiday ? "Save changes" : "Add holiday"}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
