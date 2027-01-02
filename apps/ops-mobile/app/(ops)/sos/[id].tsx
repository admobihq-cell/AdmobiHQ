import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, Card, CardHeader, Divided, Segmented, Sheet, Screen, Text, lightUi, radii, toneColors, type as typeScale, useUi } from "@workspace/mobile-ui"
import { formatDateTime, formatRelativeTime, whatsappUrl, type SafetyIncidentDetailDto } from "@workspace/ops-contracts"
import { useLocalSearchParams } from "expo-router"
import { useState } from "react"
import { Linking, View } from "react-native"

import { Avatar, initialsOf } from "@/components/app/header-actions"
import { SkeletonIncident } from "@/components/app/skeleton"
import { AckClock } from "@/components/safety/ack-clock"
import { IncidentPhotos } from "@/components/safety/incident-photos"
import { Field, Label } from "@/components/ui"
import { ApiErrorBanner } from "@/components/ui/api-error-banner"
import { formatOpsError, formatSendError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { escalationNotes, incidentLook, isLive, needsAck } from "@/lib/respond"
import { sentence } from "@/lib/sentence"

export default function SosDetailScreen() {
  usePageHeader("SOS")
  const ui = useUi()
  const { id: rawId } = useLocalSearchParams<{ id: string }>()
  const id = Number(rawId)
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const [resolving, setResolving] = useState(false)
  const [resolution, setResolution] = useState("")

  const query = useQuery({
    queryKey: ["safety", "detail", id],
    queryFn: () => client.safety.get(id),
    enabled: Number.isFinite(id),
    refetchInterval: (q) => (q.state.data && !isLive(q.state.data) ? false : 15_000),
  })
  const update = useMutation({
    mutationFn: (body: Parameters<typeof client.safety.update>[1]) => client.safety.update(id, body),
    onSuccess: () => {
      setResolving(false)
      setResolution("")
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["safety"] }),
  })

  const incident = query.data
  if (query.isPending && Number.isFinite(id)) return <SkeletonIncident />
  if (!incident) {
    return (
      <Screen>
        <ApiErrorBanner message={query.error ? formatOpsError(query.error, API_URL) : "Incident not found."} onRetry={() => void query.refetch()} />
      </Screen>
    )
  }

  const live = isLive(incident)
  const waiting = needsAck(incident)
  const busy = update.isPending
  const driver = incident.driver_name ?? "Unnamed driver"
  const lat = incident.last_lat ?? incident.reported_lat
  const lng = incident.last_lng ?? incident.reported_lng
  const logged = Boolean(incident.logged_by_name)
  const reachable = incident.has_account !== false
  const map = lat !== null && lng !== null ? `https://www.google.com/maps?q=${lat},${lng}` : null
  const failed = update.error ? <ApiErrorBanner message={formatOpsError(update.error, API_URL)} /> : null

  return (
    <Screen
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      footer={
        live ? (
          <>
            {waiting ? (
              <Button
                label="Acknowledge"
                style={{ flexGrow: 1 }}
                loading={busy && update.variables?.status === "acknowledged"}
                disabled={busy}
                onPress={() => update.mutate({ status: "acknowledged" })}
              />
            ) : null}
            {incident.status !== "in_progress" ? (
              <Button
                label="In progress"
                kind="secondary"
                style={{ flexGrow: 1 }}
                loading={busy && update.variables?.status === "in_progress"}
                disabled={busy}
                onPress={() => update.mutate({ status: "in_progress" })}
              />
            ) : null}
            <Button label="Resolve" kind={waiting ? "secondary" : "primary"} style={{ flexGrow: 1 }} disabled={busy} onPress={() => setResolving(true)} />
          </>
        ) : undefined
      }
    >
      <Banner incident={incident} driver={driver} />
      {resolving ? null : failed}

      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Avatar initials={initialsOf(driver)} size={40} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={typeScale.row}>{driver}</Text>
            <Text style={{ ...typeScale.meta, color: ui.muted }} selectable>
              {incident.driver_phone ?? (reachable ? "No number on file. Reply below instead." : "No number was given, and they have no account.")}
            </Text>
          </View>
        </View>
        {incident.driver_phone || map ? (
          <View style={{ gap: 8 }}>
            {incident.driver_phone ? (
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Button size="medium" icon="phone" label="Call driver" style={{ flex: 1 }} onPress={() => void Linking.openURL(`tel:${incident.driver_phone}`)} />
                <Button
                  size="medium"
                  kind="secondary"
                  icon="message-circle"
                  label="WhatsApp"
                  accessibilityHint="Opens a chat with the driver"
                  style={{ flex: 1 }}
                  onPress={() => void Linking.openURL(whatsappUrl(incident.driver_phone!))}
                />
              </View>
            ) : null}
            {map ? <Button size="medium" kind="secondary" icon="map-pin" label="Open map" onPress={() => void Linking.openURL(map)} /> : null}
          </View>
        ) : null}
        {incident.reported_place ? (
          <Text style={typeScale.body} selectable>
            {`They said: ${incident.reported_place}`}
          </Text>
        ) : null}
        <Text style={{ ...typeScale.meta, color: ui.muted }}>
          {map
            ? incident.last_location_at
              ? `Last seen on the map ${formatRelativeTime(incident.last_location_at)}`
              : "The map shows where it was reported"
            : logged
              ? incident.reported_place
                ? "No map position: they phoned this in."
                : "No place was given. Ask the driver where they are."
              : "No location: the phone had no signal. Ask the driver where they are."}
        </Text>
        {lat !== null && lng !== null ? (
          <Text style={{ ...typeScale.meta, color: ui.muted }} selectable>
            {/* How close the phone could tell is only known for where it was reported, not for where they've moved since. */}
            {`${lat.toFixed(5)}, ${lng.toFixed(5)}${incident.last_lat === null && incident.reported_accuracy_m ? ` (within ${incident.reported_accuracy_m} m)` : ""}`}
          </Text>
        ) : null}
      </Card>

      <Card>
        <View style={{ gap: 2 }}>
          <Text style={{ ...typeScale.meta, fontWeight: "600", color: ui.muted }}>{logged ? "What the driver said" : "Driver\u2019s note"}</Text>
          <Text style={typeScale.body} selectable>
            {incident.description || "No note. Call them."}
          </Text>
        </View>
        <IncidentPhotos incidentId={incident.id} photos={incident.photos} />
      </Card>

      {incident.resolution ? (
        <Card>
          <View style={{ gap: 2 }}>
            <Text style={{ ...typeScale.meta, fontWeight: "600", color: ui.muted }}>How it was resolved</Text>
            <Text style={typeScale.body}>{incident.resolution}</Text>
            <Text style={{ ...typeScale.meta, color: ui.muted }}>
              {[incident.resolved_by_email, incident.resolved_at ? formatDateTime(incident.resolved_at) : null].filter(Boolean).join(" · ")}
            </Text>
          </View>
        </Card>
      ) : null}

      <Updates incident={incident} driver={driver} />
      {live ? <Text style={{ ...typeScale.meta, color: ui.muted }}>{reachable ? "Only the driver can cancel an SOS. Resolving needs a note." : "Resolve it when it\u2019s handled. That needs a note."}</Text> : null}

      <Sheet
        visible={resolving}
        onClose={() => {
          if (!busy) setResolving(false)
        }}
        title="Resolve incident"
        footer={
          <>
            <Button
              label="Resolve incident"
              loading={busy}
              disabled={!resolution.trim()}
              onPress={() => update.mutate({ status: "resolved", resolution: resolution.trim() })}
            />
            <Button label="Cancel" kind="text" disabled={busy} onPress={() => setResolving(false)} />
          </>
        }
      >
        <Text style={{ ...typeScale.body, color: ui.muted }}>{`${driver} · ${sentence(incident.type)}`}</Text>
        {failed}
        <View>
          <Label>Resolution note</Label>
          <Field
            value={resolution}
            onChangeText={setResolution}
            placeholder="What happened and what you did"
            accessibilityLabel="Resolution note"
            autoCapitalize="sentences"
            multiline
            editable={!busy}
          />
        </View>
        <Text style={{ ...typeScale.meta, color: ui.muted }}>{reachable ? "The driver sees this, and it stays on the incident\u2019s record." : "This stays on the incident\u2019s record."}</Text>
      </Sheet>
    </Screen>
  )
}

/** Solid red until someone acknowledges it, then calmer. */
function Banner({ incident, driver }: { incident: SafetyIncidentDetailDto; driver: string }) {
  const ui = useUi()
  const waiting = needsAck(incident)
  const look = incidentLook(incident)
  // The light theme's red in both: dark mode's is too pale to carry white words.
  const { bg, fg } = waiting ? { bg: lightUi.bad, fg: "#FFFFFF" } : toneColors(ui, look.tone)
  return (
    <View accessibilityRole="alert" style={{ backgroundColor: bg, borderRadius: radii.card, padding: 16, gap: 2 }}>
      <Text style={{ ...typeScale.small, fontWeight: "700", letterSpacing: 0.4, textTransform: "uppercase", color: fg }}>{look.label}</Text>
      <Text style={{ ...typeScale.section, fontWeight: "800", color: fg }} accessibilityRole="header">
        {isLive(incident) ? `${driver} needs help` : driver}
      </Text>
      <Text style={{ ...typeScale.meta, color: fg }}>
        {`${sentence(incident.type)} · ${incident.severity} · ${incident.logged_by_name ? `logged by ${incident.logged_by_name}` : "reported"} ${formatRelativeTime(incident.created_at)}`}
      </Text>
      {waiting ? (
        <View style={{ paddingVertical: 4 }}>
          <AckClock incident={incident} pill />
        </View>
      ) : null}
      {escalationNotes(incident).map((note) => (
        <Text key={note} style={{ ...typeScale.meta, color: fg }}>
          {note}
        </Text>
      ))}
      {incident.acknowledged_at ? (
        <Text style={{ ...typeScale.meta, color: fg }}>
          {`Acknowledged ${formatRelativeTime(incident.acknowledged_at)} by ${incident.acknowledged_by_email ?? "the ops team"}`}
        </Text>
      ) : null}
    </View>
  )
}

function Updates({ incident, driver }: { incident: SafetyIncidentDetailDto; driver: string }) {
  const ui = useUi()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const [text, setText] = useState("")
  const [choice, setTo] = useState<"driver" | "team">("driver")
  // Nobody would get a reply: they have no account, only a phone.
  const reachable = incident.has_account !== false
  const to = reachable ? choice : "team"
  const send = useMutation({
    mutationFn: () => client.safety.reply(incident.id, { body: text.trim(), internal_note: to === "team" }),
    onSuccess: () => {
      setText("")
      setTo("driver")
    },
    // After an error too: the message may have been saved and only the answer lost.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["safety"] }),
  })
  const note = toneColors(ui, "review")

  return (
    <Card flush>
      <CardHeader title="Updates" />
      {incident.updates.length === 0 ? (
        <Text style={{ ...typeScale.meta, color: ui.muted, paddingHorizontal: 14, paddingBottom: 8 }}>Nothing yet.</Text>
      ) : (
        <Divided>
          {incident.updates.map((item) => (
            <View key={item.id} style={{ paddingHorizontal: 14, paddingVertical: 10, gap: 2, backgroundColor: item.internal_note ? note.bg : undefined }}>
              <Text style={{ ...typeScale.meta, color: item.internal_note ? note.fg : ui.muted }}>
                {[
                  item.author_type === "system" ? "Automatic" : item.author_type === "driver" ? driver : (item.author_email ?? "Ops"),
                  item.internal_note ? "team only" : null,
                  formatRelativeTime(item.created_at),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
              <Text style={{ ...typeScale.body, color: item.internal_note ? note.fg : ui.text }} selectable>
                {item.body}
              </Text>
            </View>
          ))}
        </Divided>
      )}
      <View style={{ padding: 14, gap: 10 }}>
        {reachable ? (
          <Segmented
            options={[
              { value: "driver", label: "To the driver" },
              { value: "team", label: "Team only" },
            ]}
            value={to}
            onChange={setTo}
          />
        ) : (
          <Text style={{ ...typeScale.meta, color: ui.muted }}>They have no account, so only the team sees this. Call them instead.</Text>
        )}
        <Field
          value={text}
          onChangeText={setText}
          placeholder={to === "team" ? "A note only the team sees" : "Write to the driver"}
          accessibilityLabel={to === "team" ? "Note to the team" : "Message to the driver"}
          autoCapitalize="sentences"
          multiline
          editable={!send.isPending}
          style={{ minHeight: 76 }}
        />
        {send.error ? <ApiErrorBanner message={formatSendError(send.error, API_URL)} /> : null}
        <Button size="medium" label={to === "team" ? "Save note" : "Send to driver"} loading={send.isPending} disabled={!text.trim()} onPress={() => send.mutate()} />
      </View>
    </Card>
  )
}
