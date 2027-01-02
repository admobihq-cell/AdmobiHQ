import { useUser } from "@clerk/clerk-expo"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Card, Chip, EDGE, IconButton, Row, Screen, Segmented, Text, radii, toneColors, type as typeScale, useUi } from "@workspace/mobile-ui"
import { SUPPORT_PRIORITIES, SUPPORT_STATUSES, formatRelativeTime, type SupportCaseDetailDto } from "@workspace/ops-contracts"
import { useLocalSearchParams } from "expo-router"
import { useRef, useState } from "react"
import { Linking, RefreshControl, ScrollView, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { Avatar, initialsOf } from "@/components/app/header-actions"
import { KeyboardView } from "@/components/app/keyboard-view"
import { SkeletonConversation } from "@/components/app/skeleton"
import { Field } from "@/components/ui"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { BottomSheetPicker } from "@/components/ui/bottom-sheet-picker"
import { formatOpsError, formatSendError } from "@/lib/format-error"
import { useOpenHref } from "@/lib/open-href"
import { API_URL, useCan, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { caseFrom, caseLook } from "@/lib/respond"
import { sentence } from "@/lib/sentence"

type CasePatch = { status?: string; priority?: string; assigned_to_clerk_id?: string | null; assigned_to_email?: string | null }

export default function SupportCaseDetailScreen() {
  const ui = useUi()
  const { id: rawId } = useLocalSearchParams<{ id: string }>()
  const id = Number(rawId)
  const insets = useSafeAreaInsets()
  const client = useOpsClient()
  const { user } = useUser()
  const queryClient = useQueryClient()
  const openHref = useOpenHref()
  const can = useCan()
  const scroll = useRef<ScrollView>(null)
  const [text, setText] = useState("")
  const [to, setTo] = useState<"them" | "team">("them")
  const [picking, setPicking] = useState<"status" | "priority" | null>(null)

  const query = useQuery({
    queryKey: ["support", "detail", id],
    queryFn: () => client.support.get(id),
    enabled: Number.isFinite(id),
    // A new message appears while the case is open on screen.
    refetchInterval: 15_000,
  })
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["support"] })
  const update = useMutation({
    mutationFn: (patch: CasePatch) => client.support.update(id, patch as never),
    onSettled: refresh,
  })
  const reply = useMutation({
    mutationFn: () => client.support.reply(id, { body: text.trim(), internal_note: to === "team" }),
    onSuccess: () => {
      setText("")
      setTo("them")
    },
    // After an error too: the reply may have been saved and only the answer lost.
    onSettled: refresh,
  })

  const data = query.data
  usePageHeader(data?.subject ?? "Support case")
  if (query.isPending && Number.isFinite(id)) return <SkeletonConversation />
  if (!data) {
    return (
      <Screen>
        <ApiErrorBanner message={query.error ? formatOpsError(query.error, API_URL) : "Case not found."} onRetry={() => void query.refetch()} />
      </Screen>
    )
  }

  const failed = reply.error ?? update.error
  const mine = Boolean(user && data.assigned_to_clerk_id === user.id)
  const first = data.contact_name.split(" ")[0] ?? data.contact_name
  const look = caseLook(data.status)
  const related = data.related
  // Invoices and quotes have a page of their own; a payment is found in Money.
  const relatedHref = !related
    ? null
    : related.type === "campaign"
      ? `/campaigns/${related.id}`
      : related.type === "billing_document"
        ? `/finances/documents/${related.id}`
        : "/finances"
  const canOpenRelated = can([related?.type === "campaign" ? "campaigns" : "finances"])
  const send = () => {
    if (text.trim() && !reply.isPending) reply.mutate()
  }

  return (
    <KeyboardView style={{ backgroundColor: ui.ground }}>
      <ScrollView
        ref={scroll}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: EDGE, paddingTop: 4, paddingBottom: 20, gap: 12 }}
        keyboardShouldPersistTaps="handled"
        // Opens on the latest message, and follows a new one.
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
        refreshControl={<RefreshControl refreshing={false} onRefresh={() => void query.refetch()} tintColor={ui.muted} colors={[ui.ink]} />}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Avatar initials={initialsOf(data.contact_name)} soft />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={typeScale.row}>{caseFrom(data)}</Text>
            <Text style={{ ...typeScale.meta, color: ui.muted }} selectable>
              {data.contact_email}
            </Text>
          </View>
          {data.contact_phone ? (
            <IconButton icon="phone" label={`Call ${data.contact_phone}`} onPress={() => void Linking.openURL(`tel:${data.contact_phone}`)} />
          ) : null}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Chip label={look.label} tone={look.tone} disabled={update.isPending} onPress={() => setPicking("status")} />
          <Chip label={`${sentence(data.priority)} priority`} tone={data.priority === "urgent" ? "bad" : "neutral"} disabled={update.isPending} onPress={() => setPicking("priority")} />
          <Chip
            label={mine ? "Yours" : data.assigned_to_email ? `With ${data.assigned_to_email.split("@")[0]}` : "Assign to me"}
            selected={mine}
            disabled={update.isPending || !user}
            onPress={() =>
              update.mutate(
                mine
                  ? { assigned_to_clerk_id: null, assigned_to_email: null }
                  : { assigned_to_clerk_id: user!.id, assigned_to_email: user!.primaryEmailAddress?.emailAddress ?? null },
              )
            }
          />
        </View>
        <Text style={{ ...typeScale.meta, color: ui.muted }}>{`#${data.id} · ${sentence(data.category)} · opened ${formatRelativeTime(data.created_at)}`}</Text>
        {related && relatedHref ? (
          <Card flush>
            <Row
              icon={related.type === "campaign" ? "monitor" : "file-text"}
              title={related.label}
              detail={canOpenRelated ? "What this case is about" : "What this case is about. You don't have access to open it."}
              onPress={canOpenRelated ? () => openHref(relatedHref) : undefined}
            />
          </Card>
        ) : null}
        {data.messages.map((message) => (
          <Bubble key={message.id} message={message} from={data.contact_name} me={user?.primaryEmailAddress?.emailAddress} />
        ))}
      </ScrollView>

      <View
        style={{
          gap: 10,
          paddingHorizontal: EDGE,
          paddingTop: 12,
          paddingBottom: Math.max(insets.bottom, 12),
          borderTopWidth: 1,
          borderTopColor: ui.border,
          backgroundColor: ui.ground,
        }}
      >
        {failed ? (
          <ApiErrorBanner
            message={reply.error ? formatSendError(reply.error, API_URL) : formatOpsError(failed, API_URL)}
            onDismiss={() => {
              reply.reset()
              update.reset()
            }}
          />
        ) : null}
        <Segmented
          options={[
            { value: "them", label: `Reply to ${first}` },
            { value: "team", label: "Team only" },
          ]}
          value={to}
          onChange={setTo}
        />
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
          <Field
            style={{ flex: 1, minHeight: 48, maxHeight: 132, backgroundColor: to === "team" ? ui.reviewSoft : ui.card }}
            value={text}
            onChangeText={setText}
            placeholder={to === "team" ? "A note only the team sees" : `Reply to ${first}`}
            accessibilityLabel={to === "team" ? "Note to the team" : "Reply"}
            autoCapitalize="sentences"
            multiline
            editable={!reply.isPending}
          />
          <IconButton
            sends
            icon={reply.isPending ? "more-horizontal" : to === "team" ? "lock" : "arrow-up"}
            label={to === "team" ? "Save note" : "Send reply"}
            tone="ink"
            size={48}
            disabled={!text.trim() || reply.isPending}
            onPress={send}
          />
        </View>
      </View>

      <BottomSheetPicker
        visible={picking === "status"}
        onClose={() => setPicking(null)}
        title="Status"
        options={SUPPORT_STATUSES.map((value) => ({ value, label: caseLook(value).label }))}
        value={data.status}
        onSelect={(status) => {
          setPicking(null)
          if (status !== data.status) update.mutate({ status })
        }}
      />
      <BottomSheetPicker
        visible={picking === "priority"}
        onClose={() => setPicking(null)}
        title="Priority"
        options={SUPPORT_PRIORITIES.map((value) => ({ value, label: sentence(value) }))}
        value={data.priority}
        onSelect={(priority) => {
          setPicking(null)
          if (priority !== data.priority) update.mutate({ priority })
        }}
      />
    </KeyboardView>
  )
}

/** Theirs on the left, ours on the right, and notes the customer never sees in yellow. */
function Bubble({ message, from, me }: { message: SupportCaseDetailDto["messages"][number]; from: string; me?: string }) {
  const ui = useUi()
  const theirs = message.author_type === "customer" && !message.internal_note
  const note = toneColors(ui, "review")
  const { bg, fg } = message.internal_note ? note : theirs ? { bg: ui.card, fg: ui.text } : { bg: ui.ink, fg: ui.onInk }
  const who = theirs ? from : message.author_email && message.author_email === me ? "You" : (message.author_email ?? "Admobi team")
  return (
    <View style={{ alignSelf: theirs ? "flex-start" : "flex-end", maxWidth: "86%", gap: 4 }}>
      <Text style={{ ...typeScale.meta, color: ui.muted, alignSelf: theirs ? "flex-start" : "flex-end" }}>
        {`${who}${message.internal_note ? " · team only" : ""} · ${formatRelativeTime(message.created_at)}`}
      </Text>
      <View
        style={{
          alignSelf: theirs ? "flex-start" : "flex-end",
          paddingHorizontal: 14,
          paddingVertical: 10,
          borderRadius: radii.card,
          borderWidth: theirs ? 1 : 0,
          borderColor: ui.border,
          backgroundColor: bg,
        }}
      >
        <Text style={{ ...typeScale.body, color: fg }} selectable>
          {message.body}
        </Text>
      </View>
    </View>
  )
}
