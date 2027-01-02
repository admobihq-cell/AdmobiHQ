import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Button, Card, Divided, LoadError, Notice, Screen, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import {
  INTENT_LABELS,
  OUTREACH_CHANNELS,
  OUTREACH_INTENTS,
  formatDateTime,
  templateKeyFromName,
  type AnnouncementTemplateDto,
  type OutreachChannel,
  type OutreachIntent,
} from "@workspace/ops-contracts"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"

import { AnnouncementPreview } from "@/components/announcements/announcement-preview"
import { ChannelRows, EMPTY_MESSAGE, MessageFields, messageProblem, type Message } from "@/components/announcements/message-fields"
import { SkeletonFormRecord } from "@/components/app/skeleton"
import { PickerField } from "@/components/finances/picker-field"
import { Field, Label } from "@/components/ui"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { TEMPLATES_KEY, useAnnouncementTemplates } from "@/lib/use-announcement-templates"
import { useLeaveGuard } from "@/lib/use-leave-guard"

/** Writes a template (`/new`) or changes one. */
export default function TemplateScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const isNew = id === "new"
  usePageHeader(isNew ? "New template" : "Edit template")
  const templates = useAnnouncementTemplates()
  const template = templates.data?.find((t) => String(t.id) === id)
  if (isNew || template) return <TemplateForm key={id} template={template ?? null} />
  if (templates.isPending) return <SkeletonFormRecord />
  return (
    <Screen>
      {templates.isError ? (
        <LoadError message={formatOpsError(templates.error, API_URL)} onRetry={() => void templates.refetch()} />
      ) : (
        <LoadError message="This template has been archived." />
      )}
    </Screen>
  )
}

function TemplateForm({ template }: { template: AnnouncementTemplateDto | null }) {
  const ui = useUi()
  const client = useOpsClient()
  const router = useRouter()
  const queryClient = useQueryClient()
  const [name, setName] = useState(template?.name ?? "")
  const [intent, setIntent] = useState<OutreachIntent>(template?.intent ?? "general")
  const [channels, setChannels] = useState<OutreachChannel[]>(template?.default_channels ?? [...OUTREACH_CHANNELS])
  const [message, setMessage] = useState<Message>(
    template ? { title: template.title, body: template.body, email_subject: template.email_subject, email_body: template.email_body } : EMPTY_MESSAGE,
  )
  const [touched, setTouched] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [archiving, setArchiving] = useState(false)
  const allowLeaving = useLeaveGuard(touched)

  const edit =
    <A,>(apply: (next: A) => void) =>
    (next: A) => {
      setTouched(true)
      setProblem(null)
      apply(next)
    }
  const done = () => {
    void queryClient.invalidateQueries({ queryKey: TEMPLATES_KEY })
    allowLeaving()
    router.back()
  }
  const failed = (error: unknown) => {
    const text = formatOpsError(error, API_URL)
    setArchiving(false)
    setProblem(text.includes("already exists") ? "Another template has that name. Choose a different one." : text)
  }

  const save = useMutation({
    mutationFn: () => {
      const values = {
        name: name.trim(),
        intent,
        default_channels: channels,
        title: message.title.trim(),
        body: message.body.trim(),
        email_subject: message.email_subject.trim(),
        email_body: message.email_body.trim(),
      }
      return template ? client.announcementTemplates.update(template.id, values) : client.announcementTemplates.create({ key: templateKeyFromName(name), ...values })
    },
    onSuccess: done,
    onError: failed,
  })
  const archive = useMutation({ mutationFn: () => client.announcementTemplates.archive(template!.id), onSuccess: done, onError: failed })
  const busy = save.isPending || archive.isPending

  const submit = () => {
    // The email is always kept, so whoever sends this can turn Email on.
    const found = !name.trim()
      ? "Give the template a name."
      : channels.length === 0
        ? "Choose at least one way to send it."
        : !message.email_subject.trim() || !message.email_body.trim()
          ? (messageProblem(message, false) ?? "Add an email subject and an email.")
          : messageProblem(message, true)
    setProblem(found)
    if (!found) save.mutate()
  }

  return (
    <>
      <Screen
        footer={
          <View style={{ flex: 1, gap: 10 }}>
            {problem ? <Notice title={problem} /> : null}
            <Button sends label={template ? "Save changes" : "Save template"} loading={save.isPending} disabled={busy} onPress={submit} />
          </View>
        }
      >
        <View>
          <Label>Name</Label>
          <Field value={name} onChangeText={edit(setName)} placeholder="Low wallet reminder" accessibilityLabel="Name" autoCapitalize="sentences" maxLength={80} editable={!busy} />
        </View>
        <PickerField
          label="Use it for"
          placeholder="Choose one"
          options={OUTREACH_INTENTS.map((value) => ({ value, label: INTENT_LABELS[value] }))}
          value={intent}
          onSelect={edit((value: string) => setIntent(value as OutreachIntent))}
          disabled={busy}
        />
        <View>
          <Label>Send by</Label>
          <Card flush>
            <Divided>{ChannelRows({ value: channels, onChange: edit(setChannels), disabled: busy })}</Divided>
          </Card>
        </View>
        <MessageFields value={message} onChange={edit(setMessage)} email disabled={busy} />
        <AnnouncementPreview title={message.title} body={message.body} targetApps={["customer-mobile"]} />
        {template ? (
          <>
            <Text style={{ ...typeScale.meta, color: ui.muted }}>
              Last changed {formatDateTime(template.updated_at)} by {template.updated_by_email}
            </Text>
            <Button kind="text" label="Archive this template" disabled={busy} onPress={() => setArchiving(true)} />
          </>
        ) : null}
      </Screen>
      <ConfirmDialog
        sends
        visible={archiving}
        title={`Archive “${template?.name}”?`}
        message="It can no longer be chosen for new messages. Messages already sent from it aren't affected."
        confirmLabel={archive.isPending ? "Archiving…" : "Archive"}
        destructive
        onConfirm={() => {
          if (!archive.isPending) archive.mutate()
        }}
        onCancel={() => {
          if (!archive.isPending) setArchiving(false)
        }}
      />
    </>
  )
}
