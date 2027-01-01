import { Chip, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import {
  OUTREACH_BODY_MAX,
  OUTREACH_CHANNELS,
  OUTREACH_CHANNEL_LABELS,
  OUTREACH_TITLE_MAX,
  findUnknownPlaceholders,
  insertAtSelection,
  type OutreachChannel,
} from "@workspace/ops-contracts"
import { useState } from "react"
import { View } from "react-native"

import { CheckRow } from "@/components/announcements/check-row"
import { Field, Label } from "@/components/ui"

export type Message = { title: string; body: string; email_subject: string; email_body: string }
export const EMPTY_MESSAGE: Message = { title: "", body: "", email_subject: "", email_body: "" }

const FIELDS = {
  title: { label: "Title", max: OUTREACH_TITLE_MAX, placeholder: "New payout schedule", lines: 1 },
  body: { label: "Message", max: OUTREACH_BODY_MAX, placeholder: "What should people know?", lines: 4 },
  email_subject: { label: "Email subject", max: 150, placeholder: "", lines: 1 },
  email_body: { label: "Email", max: 5000, placeholder: "", lines: 8 },
} as const
type FieldName = keyof typeof FIELDS

const TOKENS = [
  { token: "{{first_name}}", label: "First name" },
  { token: "{{org_name}}", label: "Organisation" },
]

/** What's missing from the wording, or null when it can be sent. A tag nobody fills in would reach people as typed. */
export function messageProblem(message: Message, email: boolean): string | null {
  if (!message.title.trim()) return "Add a title."
  if (!message.body.trim()) return "Write a message."
  if (email && (!message.email_subject.trim() || !message.email_body.trim())) return "Add an email subject and an email, or turn Email off."
  const unknown = findUnknownPlaceholders([message.title, message.body, ...(email ? [message.email_subject, message.email_body] : [])].join("\n"))
  return unknown.length ? `${unknown.join(", ")} won't be filled in. Use the First name or Organisation button instead.` : null
}

/** The wording of an announcement or template, with buttons that put a person's name where the cursor is. */
export function MessageFields({ value, onChange, email, disabled = false }: { value: Message; onChange: (next: Message) => void; email: boolean; disabled?: boolean }) {
  const ui = useUi()
  // Which field the name buttons write into, and where its cursor is.
  const [active, setActive] = useState<FieldName>("body")
  const [selections, setSelections] = useState<Partial<Record<FieldName, { start: number; end: number }>>>({})
  const names: FieldName[] = email ? ["title", "body", "email_subject", "email_body"] : ["title", "body"]
  const target = names.includes(active) ? active : "body"

  const insert = (token: string) => {
    const result = insertAtSelection(value[target], token, selections[target] ?? null, FIELDS[target].max)
    if (!result) return // It would pass the limit. The web refuses too.
    onChange({ ...value, [target]: result.value })
    setSelections((now) => ({ ...now, [target]: { start: result.cursor, end: result.cursor } }))
  }

  const personalise = (
    <View style={{ gap: 8 }}>
      <Text style={{ ...typeScale.meta, color: ui.muted }}>Add to the {FIELDS[target].label.toLowerCase()}, filled in for each person</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {TOKENS.map((t) => (
          <Chip key={t.token} label={`+ ${t.label}`} disabled={disabled} onPress={() => insert(t.token)} />
        ))}
      </View>
    </View>
  )

  return (
    <>
      {names.map((name) => {
        const field = FIELDS[name]
        const left = field.max - value[name].length
        return (
          <View key={name}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }}>
              <Label>{field.label}</Label>
              <Text style={{ ...typeScale.meta, color: left <= 10 ? ui.bad : ui.muted }} accessibilityLabel={`${left} characters left`}>
                {value[name].length}/{field.max}
              </Text>
            </View>
            <Field
              value={value[name]}
              onChangeText={(text) => onChange({ ...value, [name]: text })}
              onFocus={() => setActive(name)}
              selection={selections[name]}
              onSelectionChange={(event) => {
                const { selection } = event.nativeEvent
                setSelections((now) => ({ ...now, [name]: selection }))
              }}
              maxLength={field.max}
              placeholder={field.placeholder}
              accessibilityLabel={field.label}
              autoCapitalize="sentences"
              multiline={field.lines > 1}
              style={field.lines > 4 ? { minHeight: 184 } : undefined}
              editable={!disabled}
            />
            {name === "email_body" ? (
              <Text style={{ ...typeScale.meta, color: ui.muted, marginTop: 6 }}>
                Leave a blank line between paragraphs. We add a line saying why they got it, and replies reach support.
              </Text>
            ) : null}
          </View>
        )
      })}
      {personalise}
    </>
  )
}

const CHANNEL_HINTS: Record<OutreachChannel, string> = {
  in_app: "In the app's inbox and on the web",
  push: "On phones with the advertiser app",
  email: "Replies reach support",
}

/** How it goes out: any mix of the three. */
export function ChannelRows({
  value,
  onChange,
  disabled,
  pushHint,
}: {
  value: OutreachChannel[]
  onChange: (next: OutreachChannel[]) => void
  disabled?: boolean
  /** When phones other than advertisers' get it too. */
  pushHint?: string
}) {
  return OUTREACH_CHANNELS.map((channel) => (
    <CheckRow
      key={channel}
      label={OUTREACH_CHANNEL_LABELS[channel]}
      detail={channel === "push" && pushHint ? pushHint : CHANNEL_HINTS[channel]}
      checked={value.includes(channel)}
      disabled={disabled}
      onPress={() => onChange(OUTREACH_CHANNELS.filter((c) => (c === channel ? !value.includes(c) : value.includes(c))))}
    />
  ))
}
