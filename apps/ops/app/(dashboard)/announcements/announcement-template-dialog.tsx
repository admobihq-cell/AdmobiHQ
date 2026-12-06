"use client"

import { useState } from "react"

import {
  findUnknownPlaceholders,
  OUTREACH_BODY_MAX,
  OUTREACH_INTENTS,
  OUTREACH_TITLE_MAX,
  type AnnouncementTemplateDto,
  type OutreachChannel,
  type OutreachIntent,
} from "@workspace/ops-contracts"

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
import { Label } from "@workspace/ui/components/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { Textarea } from "@workspace/ui/components/textarea"

import { AnnouncementPreview } from "./announcement-preview"
import {
  CharCount,
  ChannelPicker,
  INTENT_LABELS,
  PlaceholderChips,
  useTokenInsertion,
} from "./outreach-fields"

export type TemplateFormValues = {
  name: string
  intent: OutreachIntent
  title: string
  body: string
  email_subject: string
  email_body: string
  default_channels: OutreachChannel[]
}

const EMPTY: TemplateFormValues = {
  name: "",
  intent: "general",
  title: "",
  body: "",
  email_subject: "",
  email_body: "",
  default_channels: ["in_app", "push", "email"],
}

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** null creates a new template. */
  template: AnnouncementTemplateDto | null
  saving?: boolean
  onSubmit: (values: TemplateFormValues) => void
}

function initialValues(template: AnnouncementTemplateDto | null): TemplateFormValues {
  return template
    ? {
        name: template.name,
        intent: template.intent,
        title: template.title,
        body: template.body,
        email_subject: template.email_subject,
        email_body: template.email_body,
        default_channels: template.default_channels,
      }
    : EMPTY
}

export function AnnouncementTemplateDialog({ open, onOpenChange, template, saving = false, onSubmit }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        {/* The content unmounts when the dialog closes, so the form starts fresh on every open. */}
        <TemplateForm template={template} saving={saving} onSubmit={onSubmit} onCancel={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function TemplateForm({
  template,
  saving,
  onSubmit,
  onCancel,
}: {
  template: AnnouncementTemplateDto | null
  saving: boolean
  onSubmit: (values: TemplateFormValues) => void
  onCancel: () => void
}) {
  const [values, setValues] = useState<TemplateFormValues>(() => initialValues(template))
  const set = <K extends keyof TemplateFormValues>(key: K) => (next: TemplateFormValues[K]) =>
    setValues((current) => ({ ...current, [key]: next }))

  const tokens = useTokenInsertion(
    [
      { name: "title", value: values.title, set: set("title"), max: OUTREACH_TITLE_MAX },
      { name: "body", value: values.body, set: set("body"), max: OUTREACH_BODY_MAX },
      { name: "email_subject", value: values.email_subject, set: set("email_subject"), max: 150 },
      { name: "email_body", value: values.email_body, set: set("email_body"), max: 5000 },
    ],
    "body",
  )

  const unknown = findUnknownPlaceholders(
    [values.title, values.body, values.email_subject, values.email_body].join("\n"),
  )
  const filled = [values.name, values.title, values.body, values.email_subject, values.email_body].every(
    (v) => v.trim() !== "",
  )
  const canSubmit = !saving && filled && unknown.length === 0 && values.default_channels.length > 0

  return (
    <>
        <DialogHeader>
          <DialogTitle>{template ? "Edit template" : "New template"}</DialogTitle>
          <DialogDescription>
            A starting point for messages to advertiser organizations. Whoever sends it can still
            edit the wording first.
          </DialogDescription>
        </DialogHeader>

        <form
          className="flex flex-col gap-6"
          onSubmit={(e) => {
            e.preventDefault()
            if (!canSubmit) return
            onSubmit({
              ...values,
              name: values.name.trim(),
              title: values.title.trim(),
              body: values.body.trim(),
              email_subject: values.email_subject.trim(),
              email_body: values.email_body.trim(),
            })
          }}
        >
          <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_17rem] md:gap-8">
            <div className="flex flex-col gap-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="template-name">Name</Label>
                  <Input
                    id="template-name"
                    value={values.name}
                    onChange={(e) => set("name")(e.target.value)}
                    placeholder="e.g. Dormant check-in"
                    maxLength={80}
                    required
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="template-intent">Use it for</Label>
                  <Select value={values.intent} onValueChange={(v) => set("intent")(v as OutreachIntent)}>
                    <SelectTrigger id="template-intent" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {OUTREACH_INTENTS.map((intent) => (
                        <SelectItem key={intent} value={intent}>
                          {INTENT_LABELS[intent]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <Label htmlFor="template-title">Notification title</Label>
                  <CharCount value={values.title} max={OUTREACH_TITLE_MAX} />
                </div>
                <Input
                  id="template-title"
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
                  <Label htmlFor="template-body">Notification message</Label>
                  <CharCount value={values.body} max={OUTREACH_BODY_MAX} />
                </div>
                <Textarea
                  id="template-body"
                  ref={tokens.ref("body")}
                  value={values.body}
                  onChange={(e) => set("body")(e.target.value)}
                  onFocus={tokens.focus("body")}
                  maxLength={OUTREACH_BODY_MAX}
                  rows={3}
                  required
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="template-email-subject">Email subject</Label>
                <Input
                  id="template-email-subject"
                  ref={tokens.ref("email_subject")}
                  value={values.email_subject}
                  onChange={(e) => set("email_subject")(e.target.value)}
                  onFocus={tokens.focus("email_subject")}
                  maxLength={150}
                  required
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="template-email-body">Email</Label>
                <Textarea
                  id="template-email-body"
                  ref={tokens.ref("email_body")}
                  value={values.email_body}
                  onChange={(e) => set("email_body")(e.target.value)}
                  onFocus={tokens.focus("email_body")}
                  maxLength={5000}
                  rows={7}
                  aria-describedby="template-email-hint"
                  required
                />
                <p id="template-email-hint" className="text-xs text-muted-foreground">
                  Leave a blank line between paragraphs.
                </p>
                <PlaceholderChips onInsert={tokens.insert} />
                {unknown.length > 0 ? (
                  <p role="alert" className="text-xs text-destructive">
                    {unknown.join(", ")} won&apos;t be filled in. Use {"{{first_name}}"} or {"{{org_name}}"}.
                  </p>
                ) : null}
              </div>

              <div className="flex flex-col gap-1.5">
                <ChannelPicker value={values.default_channels} onChange={set("default_channels")} />
                <p className="text-xs text-muted-foreground">Ticked by default when this template is picked.</p>
              </div>
            </div>

            <div className="md:sticky md:top-0 md:self-start">
              <AnnouncementPreview title={values.title} body={values.body} targetApps={["customer-mobile"]} />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSubmit} loading={saving} loadingText="Saving…">
              {template ? "Save changes" : "Create template"}
            </Button>
          </DialogFooter>
        </form>
    </>
  )
}
