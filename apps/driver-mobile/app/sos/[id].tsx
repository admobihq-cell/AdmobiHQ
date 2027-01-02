import { useCallback, useEffect, useRef, useState } from "react"
import { useAuth } from "@clerk/expo"
import { useLocalSearchParams } from "expo-router"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Alert, Linking, View } from "react-native"
import {
  Button,
  Card,
  IconButton,
  LoadError,
  Pill,
  Screen,
  SkeletonThread,
  Text,
  TextInput,
  radii,
  type,
  useUi,
} from "@workspace/mobile-ui"
import { formatLabel, SAFETY_TERMINAL_STATUSES } from "@workspace/ops-contracts"

import { SkeletonReportCard } from "@/components/app/skeleton"
import { incidentLabel } from "@/components/sos/incident-types"
import {
  cancelIncident,
  getIncident,
  replyToIncident,
  uploadIncidentPhoto,
  type PendingPhoto,
} from "@/lib/sos"
import { useIncidentPing } from "@/lib/use-incident-ping"

const CLOSED: Record<string, string> = { resolved: "Resolved", cancelled: "Cancelled" }
const TERMINAL = new Set<string>(SAFETY_TERMINAL_STATUSES)

function relativeTime(iso: string): string {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000))
  if (seconds < 60) return "just now"
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

function statusLine(status: string, acknowledgedAt: string | null): string {
  if (status === "cancelled") return "You cancelled this report."
  if (status === "resolved") return "This report has been resolved."
  if (acknowledgedAt) return `The Admobi team picked this up ${relativeTime(acknowledgedAt)}`
  return "Sent. Waiting for someone to pick this up…"
}

const CallButton = () => <Button kind="danger" icon="phone-call" label="Call 999" onPress={() => void Linking.openURL("tel:999")} />

export default function SosTrackingScreen() {
  const params = useLocalSearchParams<{ id: string; pending?: string }>()
  const id = Number(params.id)
  const ui = useUi()
  const { getToken } = useAuth()
  const queryClient = useQueryClient()

  const [reply, setReply] = useState("")
  const [uploading, setUploading] = useState(0)

  const authedToken = useCallback(async () => {
    const token = await getToken()
    if (!token) throw new Error("Not signed in")
    return token
  }, [getToken])

  const incidentQuery = useQuery({
    queryKey: ["sos", id],
    queryFn: async () => getIncident(await authedToken(), id),
    enabled: Number.isFinite(id),
    refetchInterval: (query) => {
      const status = query.state.data?.status
      return status && TERMINAL.has(status) ? false : 20_000
    },
  })

  const incident = incidentQuery.data

  useIncidentPing(
    Number.isFinite(id) ? id : null,
    incident?.status ?? null,
    useCallback(() => getToken(), [getToken]),
  )

  // Photos chosen on the submit screen upload here, one call each, so ops was
  // already alerted before any of this ran. Guarded by a ref so a re-render or
  // a refetch can't start the uploads twice.
  const uploadedPending = useRef(false)
  useEffect(() => {
    if (uploadedPending.current || !params.pending || !Number.isFinite(id)) return
    uploadedPending.current = true

    let pending: PendingPhoto[] = []
    try {
      pending = JSON.parse(params.pending) as PendingPhoto[]
    } catch {
      return
    }
    if (pending.length === 0) return

    void (async () => {
      setUploading(pending.length)
      let failed = 0
      for (const photo of pending) {
        try {
          await uploadIncidentPhoto(await authedToken(), id, photo)
        } catch (error) {
          // One failed photo must not stop the rest, and must never surface as
          // "your report failed" — the report is already filed.
          console.error("[sos] photo upload failed", error)
          failed += 1
        } finally {
          setUploading((n) => n - 1)
        }
      }
      if (failed > 0) {
        Alert.alert(
          failed === 1 ? "A photo didn't upload" : `${failed} photos didn't upload`,
          "The team already has your report. Describe what the photos show in a message.",
        )
      }
      void queryClient.invalidateQueries({ queryKey: ["sos", id] })
    })()
  }, [params.pending, id, authedToken, queryClient])

  const replyMutation = useMutation({
    mutationFn: async (body: string) => replyToIncident(await authedToken(), id, body),
    onSuccess: () => {
      setReply("")
      void queryClient.invalidateQueries({ queryKey: ["sos", id] })
    },
    onError: () => Alert.alert("Not sent", "That message didn't go through. Try again, or call 999 if you're in danger."),
  })

  const cancelMutation = useMutation({
    mutationFn: async () => cancelIncident(await authedToken(), id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["sos", id] }),
    onError: () => Alert.alert("Not cancelled", "Couldn't cancel the report. Try again."),
  })

  const confirmCancel = () =>
    Alert.alert("Cancel this report?", "The team will stop responding to it. You can always send a new one.", [
      { text: "Keep it open", style: "cancel" },
      { text: "Cancel report", style: "destructive", onPress: () => cancelMutation.mutate() },
    ])

  if (!incident) {
    return (
      <Screen>
        {incidentQuery.isPending && Number.isFinite(id) ? (
          <>
            {/* Never a wait between a driver and 999. */}
            <CallButton />
            <SkeletonReportCard />
            <SkeletonThread />
          </>
        ) : (
          <>
            <LoadError
              message="We couldn't load this report. If you sent it, the team still has it."
              note="If you sent this report, the team still has it."
              onRetry={() => void incidentQuery.refetch()}
            />
            <CallButton />
          </>
        )}
      </Screen>
    )
  }

  const live = !TERMINAL.has(incident.status)

  return (
    <Screen
      refreshing={incidentQuery.isRefetching}
      onRefresh={() => void incidentQuery.refetch()}
      footer={
        live ? (
          <View style={{ flex: 1, flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
            <TextInput
              value={reply}
              onChangeText={setReply}
              multiline
              maxLength={4000}
              placeholder="Message the Admobi team"
              placeholderTextColor={ui.muted}
              accessibilityLabel="Message to the Admobi team"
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
              label="Send message"
              tone="ink"
              size={52}
              disabled={!reply.trim() || replyMutation.isPending}
              onPress={() => replyMutation.mutate(reply.trim())}
            />
          </View>
        ) : undefined
      }
    >
      {live ? <CallButton /> : null}
      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text style={type.section}>{incidentLabel(incident.type)}</Text>
          <Pill
            tone={live ? (incident.acknowledged_at ? "good" : "review") : "neutral"}
            label={live ? (incident.acknowledged_at ? "Team is on it" : "Sent") : CLOSED[incident.status] ?? formatLabel(incident.status)}
          />
        </View>
        <Text style={type.body}>{statusLine(incident.status, incident.acknowledged_at)}</Text>
        <Text style={{ ...type.meta, color: ui.muted }}>
          Sent {relativeTime(incident.created_at)}
          {incident.photo_count > 0 ? ` · ${incident.photo_count} photo${incident.photo_count === 1 ? "" : "s"}` : ""}
          {uploading > 0 ? ` · uploading ${uploading}…` : ""}
        </Text>
        {live ? (
          <Text style={{ ...type.meta, color: ui.muted }}>
            {incident.reported_lat === null
              ? "Your location wasn't available. Tell the team where you are in a message below."
              : "Keep this screen open: replies show up here, and your location keeps updating for the team."}
          </Text>
        ) : null}
      </Card>

      {!live && incident.resolution ? (
        <Card>
          <Text style={type.card} accessibilityRole="header">
            How it was resolved
          </Text>
          <Text selectable style={{ ...type.body, color: ui.muted }}>
            {incident.resolution}
          </Text>
        </Card>
      ) : null}

      {incident.updates.map((update) => {
        if (update.author_type === "system") {
          return (
            <Text key={update.id} style={{ ...type.meta, color: ui.muted, textAlign: "center" }}>
              {update.body}
            </Text>
          )
        }
        const mine = update.author_type === "driver"
        return (
          <View key={update.id} style={{ alignItems: mine ? "flex-end" : "flex-start", gap: 4 }}>
            <View
              style={{
                maxWidth: "84%",
                paddingHorizontal: 14,
                paddingVertical: 10,
                borderRadius: radii.card,
                borderWidth: 1,
                borderColor: mine ? ui.ink : ui.border,
                backgroundColor: mine ? ui.ink : ui.card,
              }}
            >
              <Text selectable style={{ ...type.body, color: mine ? ui.onInk : ui.text }}>
                {update.body}
              </Text>
            </View>
            <Text style={{ ...type.meta, color: ui.muted }}>
              {mine ? "You" : "Admobi team"} · {relativeTime(update.created_at)}
            </Text>
          </View>
        )
      })}

      {live ? (
        <Button kind="text" size="medium" label="This was a false alarm" loading={cancelMutation.isPending} onPress={confirmCancel} />
      ) : null}
    </Screen>
  )
}
