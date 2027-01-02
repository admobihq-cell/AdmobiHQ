import { useUser } from "@clerk/expo"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"
import { Button, Card, Chip, Divided, LoadError, Row, Screen, Sheet, Text, type, useUi } from "@workspace/mobile-ui"
import type { SupportLink } from "@workspace/ops-contracts"

import { SUPPORT_TOPICS } from "@/components/support/support-ui"
import { Field } from "@/components/ui/field"
import { useCustomerSession } from "@/lib/auth/use-customer-session"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { createSupportCase, listSupportLinks } from "@/lib/support"

export default function NewSupportRequestScreen() {
  const ui = useUi()
  const router = useRouter()
  const getToken = useTokenGetter()
  const session = useCustomerSession()
  const { user } = useUser()
  const email = user?.primaryEmailAddress?.emailAddress ?? ""

  // "Your data" opens this form with the topic already picked.
  const preset = useLocalSearchParams<{ category?: string; subject?: string }>()
  const [topic, setTopic] = useState(SUPPORT_TOPICS.find((t) => t.value === preset.category)?.value ?? "general")
  const [subject, setSubject] = useState(preset.subject?.slice(0, 200) ?? "")
  const [message, setMessage] = useState(
    preset.category === "privacy" && preset.subject === "Data deletion request"
      ? "Please delete the personal data Admobi holds about me."
      : "",
  )
  const [about, setAbout] = useState<SupportLink | null>(null)
  const [picking, setPicking] = useState(false)

  const linkable = topic === "campaign" || topic === "billing"
  // Only a shortcut for the team, so a failure to load just hides it.
  const links = useQuery({
    queryKey: ["customer-support-links", topic],
    queryFn: async () => listSupportLinks(topic, await getToken()),
    enabled: linkable,
  })
  const choices = linkable ? (links.data ?? []) : []

  const send = useMutation({
    mutationFn: async () => {
      if (session.status === "loading" || !email) throw new Error("We're still loading your account. Try again.")
      return createSupportCase(
        {
          contact_name: user?.fullName || email.split("@")[0]!,
          contact_email: email,
          anonymous_device_id: session.deviceId,
          category: topic,
          subject: subject.trim(),
          message: message.trim(),
          ...(about ? { related: { type: about.type, id: about.id } } : {}),
        },
        await getToken(),
      )
    },
    // Replaces the form, so going back from the conversation doesn't return to it.
    onSuccess: (created) => router.replace(`/settings/support/${created.id}`),
  })

  return (
    <Screen
      footer={
        <Button
          sends
          label="Send request"
          disabled={!subject.trim() || !message.trim()}
          loading={send.isPending}
          onPress={() => send.mutate()}
          style={{ flex: 1 }}
        />
      }
    >
      <View style={{ gap: 8 }}>
        <Text style={type.label}>What&apos;s it about?</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {SUPPORT_TOPICS.map((t) => (
            <Chip
              key={t.value}
              label={t.label}
              selected={t.value === topic}
              onPress={() => {
                setTopic(t.value)
                setAbout(null)
              }}
            />
          ))}
        </View>
      </View>
      {choices.length ? (
        <Card flush>
          <Row
            icon={topic === "campaign" ? "volume-2" : "file-text"}
            title={topic === "campaign" ? "Which campaign?" : "Which payment or invoice?"}
            detail={about?.label ?? "Optional"}
            onPress={() => setPicking(true)}
          />
        </Card>
      ) : null}
      <Field label="Subject" value={subject} onChangeText={setSubject} maxLength={200} placeholder="Top up hasn't shown" />
      <Field label="Message" value={message} onChangeText={setMessage} multiline placeholder="Tell us what's going on" />
      {send.error ? <LoadError message={send.error.message} /> : null}
      {email ? <Text style={{ ...type.meta, color: ui.muted }}>We&apos;ll also email replies to {email}.</Text> : null}

      <Sheet
        visible={picking}
        onClose={() => setPicking(false)}
        title={topic === "campaign" ? "Which campaign?" : "Which one?"}
      >
        <Card flush>
          <Divided inset={14}>
            {[null, ...choices].map((link) => (
              <Row
                key={link ? `${link.type}:${link.id}` : "none"}
                title={link?.label ?? "Not about a specific one"}
                detail={link?.hint}
                onPress={() => {
                  setAbout(link)
                  setPicking(false)
                }}
              />
            ))}
          </Divided>
        </Card>
      </Sheet>
    </Screen>
  )
}
