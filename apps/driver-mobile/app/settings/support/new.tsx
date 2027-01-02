import { useUser } from "@clerk/expo"
import { useMutation } from "@tanstack/react-query"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { View } from "react-native"
import { Button, Chip, LoadError, Screen, Text, type, useUi } from "@workspace/mobile-ui"

import { SUPPORT_TOPICS } from "@/components/support/support-ui"
import { Field } from "@/components/ui/field"
import { useDriverSession } from "@/lib/auth/use-driver-session"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { createSupportCase } from "@/lib/support"

export default function NewSupportRequestScreen() {
  const ui = useUi()
  const router = useRouter()
  const getToken = useTokenGetter()
  const session = useDriverSession()
  const { user } = useUser()
  const email = user?.primaryEmailAddress?.emailAddress ?? ""

  // Payouts, documents and "Your data" open this form with the topic already picked.
  const preset = useLocalSearchParams<{ category?: string; subject?: string }>()
  const [topic, setTopic] = useState(SUPPORT_TOPICS.find((t) => t.value === preset.category)?.value ?? "driver")
  const [subject, setSubject] = useState(preset.subject?.slice(0, 200) ?? "")
  const [message, setMessage] = useState(
    preset.category === "privacy" && preset.subject === "Data deletion request"
      ? "Please delete the personal data Admobi holds about me."
      : "",
  )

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
              onPress={() => setTopic(t.value)}
            />
          ))}
        </View>
      </View>
      <Field label="Subject" value={subject} onChangeText={setSubject} maxLength={200} placeholder="My payout hasn't arrived" />
      <Field label="Message" value={message} onChangeText={setMessage} multiline placeholder="Tell us what's going on" />
      {send.error ? <LoadError message={send.error.message} /> : null}
      {email ? <Text style={{ ...type.meta, color: ui.muted }}>We&apos;ll also email replies to {email}.</Text> : null}
    </Screen>
  )
}
