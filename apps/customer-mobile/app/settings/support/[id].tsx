import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useLocalSearchParams, useRouter, type Href } from "expo-router"
import { useEffect, useRef, useState } from "react"
import { Keyboard, View, type ScrollView } from "react-native"
import {
  Button,
  Card,
  EmptyState,
  IconButton,
  LoadError,
  Screen,
  StackHeader,
  Text,
  TextInput,
  radii,
  type,
  useUi,
} from "@workspace/mobile-ui"
import type { SupportLink } from "@workspace/ops-contracts"

import { SkeletonListRows } from "@/components/app/skeleton"
import { SupportStatusPill, isSettled } from "@/components/support/support-ui"
import { useTokenGetter } from "@/lib/auth/use-token-getter"
import { getSupportCase, replyToSupportCase, type SupportMessage } from "@/lib/support"

const POLL_MS = 60_000

function relatedHref({ type: kind, id }: Omit<SupportLink, "hint">): Href {
  if (kind === "campaign") return `/campaigns/${id}`
  return kind === "payment" ? "/wallet/transactions" : "/wallet/invoices"
}

const dayOf = (iso: string) => {
  const at = new Date(iso)
  return at.toDateString() === new Date().toDateString()
    ? "Today"
    : at.toLocaleDateString("en-KE", { weekday: "short", day: "numeric", month: "short" })
}

function Bubble({ message, last }: { message: SupportMessage; last: boolean }) {
  const ui = useUi()
  const mine = message.author_type === "customer"
  return (
    <View style={{ alignItems: mine ? "flex-end" : "flex-start", gap: 4 }}>
      <View
        style={{
          maxWidth: "84%",
          paddingHorizontal: 14,
          paddingVertical: 10,
          borderRadius: radii.card,
          borderWidth: 1,
          borderColor: mine ? ui.ink : ui.border,
          backgroundColor: mine ? ui.ink : ui.card,
          [mine ? "borderBottomRightRadius" : "borderBottomLeftRadius"]: 4,
        }}
      >
        <Text selectable style={{ ...type.body, color: mine ? ui.onInk : ui.text }}>
          {message.body}
        </Text>
      </View>
      {last ? (
        <Text style={{ ...type.meta, color: ui.muted }}>
          {mine ? "You" : "Admobi support"} ·{" "}
          {new Date(message.created_at).toLocaleTimeString("en-KE", { hour: "numeric", minute: "2-digit" })}
        </Text>
      ) : null}
    </View>
  )
}

export default function SupportCaseScreen() {
  const ui = useUi()
  const router = useRouter()
  const caseId = Number(useLocalSearchParams<{ id: string }>().id)
  const getToken = useTokenGetter()
  const queryClient = useQueryClient()
  const scroll = useRef<ScrollView>(null)
  const [reply, setReply] = useState("")
  const queryKey = ["customer-support-case", caseId]

  const query = useQuery({
    queryKey,
    queryFn: async () => getSupportCase(caseId, await getToken()),
    enabled: Number.isFinite(caseId),
    refetchInterval: (q) => (isSettled(q.state.data?.status) ? false : POLL_MS),
  })
  const data = query.data
  const messages = data?.messages ?? []
  const settled = isSettled(data?.status)

  const send = useMutation({
    mutationFn: async (body: string) => replyToSupportCase(caseId, body, await getToken()),
    onSuccess: async () => {
      setReply("")
      await queryClient.invalidateQueries({ queryKey })
    },
  })

  useEffect(() => {
    // After layout, so the newest message is really there to scroll to.
    const timer = setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 50)
    return () => clearTimeout(timer)
  }, [messages.length])

  useEffect(() => {
    // The keyboard takes half the screen: keep the message they're answering in view.
    const shown = Keyboard.addListener("keyboardDidShow", () => scroll.current?.scrollToEnd({ animated: true }))
    return () => shown.remove()
  }, [])

  return (
    <Screen
      scrollRef={scroll}
      header={
        <StackHeader
          title={data?.subject ?? "Request"}
          onBack={() => (router.canGoBack() ? router.back() : router.replace("/settings/support"))}
        />
      }
      footer={
        data ? (
          <View style={{ flex: 1, gap: 8 }}>
            {settled ? (
              <Text style={{ ...type.meta, color: ui.muted }}>This request is {data.status}. Replying reopens it.</Text>
            ) : null}
            {send.error ? (
              <Text style={{ ...type.meta, color: ui.onBadSoft }} accessibilityLiveRegion="polite">
                Not sent. {send.error.message}
              </Text>
            ) : null}
            <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
              <TextInput
                value={reply}
                onChangeText={setReply}
                multiline
                placeholder="Write a reply"
                placeholderTextColor={ui.muted}
                accessibilityLabel="Your reply"
                style={{
                  flex: 1,
                  minHeight: 52,
                  maxHeight: 140,
                  paddingHorizontal: 16,
                  paddingVertical: 14,
                  fontSize: 17,
                  borderRadius: radii.button,
                  borderWidth: 1,
                  borderColor: ui.border,
                  backgroundColor: ui.card,
                  color: ui.text,
                }}
              />
              <IconButton
                icon="arrow-up"
                label="Send reply"
                tone="ink"
                size={52}
                disabled={!reply.trim() || send.isPending}
                onPress={() => send.mutate(reply.trim())}
              />
            </View>
          </View>
        ) : undefined
      }
    >
      {data ? (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <SupportStatusPill status={data.status} />
            <Text style={{ ...type.meta, color: ui.muted }}>Request #{data.id}</Text>
          </View>
          {data.related ? (
            <Button
              kind="secondary"
              size="medium"
              icon="link"
              label={data.related.label}
              onPress={() => router.push(relatedHref(data.related!))}
            />
          ) : null}
          {messages.map((m, i) => {
            const day = dayOf(m.created_at)
            const previous = messages[i - 1]
            const next = messages[i + 1]
            return (
              <View key={m.id} style={{ gap: 12 }}>
                {previous && dayOf(previous.created_at) === day ? null : (
                  <Text style={{ ...type.meta, color: ui.muted, textAlign: "center" }}>{day}</Text>
                )}
                <Bubble message={m} last={next?.author_type !== m.author_type || dayOf(next.created_at) !== day} />
              </View>
            )
          })}
        </>
      ) : query.isError ? (
        <LoadError message={query.error.message} onRetry={() => void query.refetch()} />
      ) : query.isPending && Number.isFinite(caseId) ? (
        <Card flush>
          <SkeletonListRows count={3} />
        </Card>
      ) : (
        <Card>
          <EmptyState icon="message-circle" title="We can't find this request" detail="It may belong to another account." />
        </Card>
      )}
    </Screen>
  )
}
