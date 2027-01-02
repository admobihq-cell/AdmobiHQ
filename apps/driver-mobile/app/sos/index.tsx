import { useAuth } from "@clerk/expo"
import { useQuery } from "@tanstack/react-query"
import * as ImagePicker from "expo-image-picker"
import { useRouter } from "expo-router"
import { useState } from "react"
import { Alert, Image, Linking, Pressable, View } from "react-native"
import {
  Button,
  Card,
  CardHeader,
  Divided,
  Icon,
  Notice,
  Row,
  Screen,
  Text,
  TourTarget,
  radii,
  type as textType,
  useUi,
} from "@workspace/mobile-ui"
import { formatLabel, justSentReport, SAFETY_INCIDENT_TYPES, SAFETY_TERMINAL_STATUSES, type SafetyIncidentType } from "@workspace/ops-contracts"

import { INCIDENT_TYPES, SOS_RED, incidentLabel } from "@/components/sos/incident-types"
import { Field } from "@/components/ui/field"
import { shortDate } from "@/lib/driver-payouts"
import { captureLocation, createIncident, listMyIncidents, type PendingPhoto } from "@/lib/sos"
import { MAX_PENDING_PHOTOS, pendingPhotoFromAsset } from "@/lib/sos-photos"

const TERMINAL = new Set<string>(SAFETY_TERMINAL_STATUSES)

export default function SosSubmitScreen() {
  const ui = useUi()
  const router = useRouter()
  const { getToken } = useAuth()

  const [type, setType] = useState<SafetyIncidentType | null>(null)
  const [description, setDescription] = useState("")
  const [photos, setPhotos] = useState<PendingPhoto[]>([])
  const [submitting, setSubmitting] = useState(false)

  // Extra, never in the way: if this doesn't load, the form works exactly the same.
  const reports = useQuery({
    queryKey: ["sos"],
    queryFn: async () => {
      const token = await getToken()
      if (!token) throw new Error("Not signed in")
      return (await listMyIncidents(token)).items
    },
    meta: { persist: false },
  })
  const open = reports.data?.find((r) => !TERMINAL.has(r.status))
  const past = (reports.data ?? []).filter((r) => TERMINAL.has(r.status)).slice(0, 5)

  const addPhotos = async (from: "camera" | "library") => {
    const remaining = MAX_PENDING_PHOTOS - photos.length
    if (remaining <= 0) return

    // The camera refuses without permission, and on an iPhone it never asks by itself.
    if (from === "camera" && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
      Alert.alert("Camera is off", "Allow camera access in your phone's settings, then try again. You can send the report without a photo.")
      return
    }

    const result =
      from === "camera"
        ? await ImagePicker.launchCameraAsync({ quality: 0.7 })
        : await ImagePicker.launchImageLibraryAsync({
            quality: 0.7,
            allowsMultipleSelection: true,
            selectionLimit: remaining,
            mediaTypes: ["images"],
          })

    if (result.canceled) return
    setPhotos((current) =>
      [...current, ...result.assets.map(pendingPhotoFromAsset)].slice(0, MAX_PENDING_PHOTOS),
    )
  }

  const submit = async () => {
    if (!type || submitting) return
    setSubmitting(true)
    // Photos upload from the tracking screen, not here: ops is alerted the moment the report is
    // filed, and a failed upload must never lose it.
    const track = (id: number) =>
      router.replace({ pathname: "/sos/[id]", params: { id: String(id), pending: JSON.stringify(photos) } })
    let sentAt = 0
    try {
      const token = await getToken()
      if (!token) throw new Error("Not signed in")

      // Location is captured here, not on screen entry, so the permission
      // prompt only appears once the driver has committed to sending.
      const location = await captureLocation()

      sentAt = Date.now()
      const incident = await createIncident(token, {
        type,
        description: description.trim() || undefined,
        ...location,
      })

      track(incident.id)
    } catch (error) {
      console.error("[sos] submit failed", error)
      // No answer doesn't mean it didn't arrive.
      const token = sentAt ? await getToken().catch(() => null) : null
      const items = token ? await listMyIncidents(token, 8_000).then((r) => r.items, () => []) : []
      const sent = justSentReport(items, type, sentAt)
      if (sent) return track(sent.id)
      Alert.alert(
        "We couldn't confirm your report",
        "It may not have reached the team. Check your connection and try again. If this is an emergency, call 999.",
        [
          { text: "Close", style: "cancel" },
          { text: "Call 999", onPress: () => void Linking.openURL("tel:999") },
        ],
      )
      setSubmitting(false)
    }
  }

  return (
    <Screen
      footer={
        <TourTarget id="sos-send" style={{ flex: 1 }}>
          <Button
            kind="danger"
            label="Send SOS"
            style={{ backgroundColor: SOS_RED }}
            loading={submitting}
            disabled={!type}
            accessibilityHint={type ? undefined : "Choose what happened first"}
            onPress={() => void submit()}
          />
        </TourTarget>
      }
    >
      {/* Emergency services first, above our own form: a driver in a real accident should not be
          reading a form to get help. */}
      <TourTarget id="sos-999" style={{ gap: 8 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Call 999. Police, ambulance, fire"
          onPress={() => void Linking.openURL("tel:999")}
          style={({ pressed }) => ({
            minHeight: 72,
            flexDirection: "row",
            alignItems: "center",
            gap: 14,
            paddingHorizontal: 18,
            borderRadius: radii.card,
            backgroundColor: SOS_RED,
            opacity: pressed ? 0.85 : 1,
          })}
        >
          <Icon name="phone-call" size={24} color="#FFFFFF" />
          <View style={{ flex: 1 }}>
            <Text style={{ ...textType.section, color: "#FFFFFF" }}>Call 999</Text>
            <Text style={{ ...textType.meta, color: "#FFFFFF" }}>Police, ambulance, fire</Text>
          </View>
        </Pressable>
        <Text style={{ ...textType.meta, color: ui.muted }}>
          Admobi is not an emergency service. If someone is hurt or in danger, call 999 first, then tell us below.
        </Text>
      </TourTarget>

      {open ? (
        <Notice
          tone="review"
          icon="message-circle"
          title={`Your ${incidentLabel(open.type).toLowerCase()} report is open`}
          detail="See replies from the team, or add to it"
          onPress={() => router.push(`/sos/${open.id}`)}
        />
      ) : null}

      <TourTarget id="sos-type" style={{ gap: 10 }}>
        <Text style={textType.section} accessibilityRole="header">
          What happened?
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {SAFETY_INCIDENT_TYPES.map((value) => {
            const selected = type === value
            return (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={incidentLabel(value)}
                onPress={() => setType(value)}
                style={{
                  flexGrow: 1,
                  flexBasis: "30%",
                  minHeight: 84,
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  padding: 8,
                  borderRadius: radii.card,
                  borderWidth: 1,
                  borderColor: selected ? ui.ink : ui.border,
                  backgroundColor: selected ? ui.ink : ui.card,
                }}
              >
                <Icon name={INCIDENT_TYPES[value].icon } size={24} color={selected ? ui.onInk : ui.text} />
                <Text style={{ ...textType.label, textAlign: "center", color: selected ? ui.onInk : ui.text }}>{incidentLabel(value)}</Text>
              </Pressable>
            )
          })}
        </View>
      </TourTarget>

      <Field
        label="Anything else? (optional)"
        value={description}
        onChangeText={setDescription}
        multiline
        placeholder="Where you are, what you need, whether anyone is hurt"
        maxLength={2000}
      />

      <View style={{ gap: 8 }}>
        <Text style={textType.label}>Photos (optional)</Text>
        {photos.length > 0 ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            {photos.map((photo, index) => (
              <View key={`${photo.uri}-${index}`}>
                <Image source={{ uri: photo.uri }} style={{ width: 72, height: 72, borderRadius: radii.tile }} accessibilityIgnoresInvertColors />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove photo ${index + 1}`}
                  hitSlop={10}
                  onPress={() => setPhotos((c) => c.filter((_, i) => i !== index))}
                  style={{
                    position: "absolute",
                    top: -6,
                    right: -6,
                    width: 26,
                    height: 26,
                    borderRadius: 13,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: ui.ink,
                  }}
                >
                  <Icon name="x" size={14} color={ui.onInk} />
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}
        {photos.length < MAX_PENDING_PHOTOS ? (
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button kind="secondary" size="medium" icon="camera" label="Take a photo" onPress={() => void addPhotos("camera")} style={{ flex: 1 }} />
            <Button kind="secondary" size="medium" icon="image" label="Choose photos" onPress={() => void addPhotos("library")} style={{ flex: 1 }} />
          </View>
        ) : null}
        <Text style={{ ...textType.meta, color: ui.muted }}>
          Up to {MAX_PENDING_PHOTOS}. They upload after your report is sent, so help is on the way first. Your location goes to the
          Admobi team with it.
        </Text>
      </View>

      {past.length > 0 ? (
        <Card flush>
          <CardHeader title="Earlier reports" />
          <Divided inset={66}>
            {past.map((r) => (
              <Row
                key={r.id}
                icon={INCIDENT_TYPES[r.type as SafetyIncidentType]?.icon ?? "help-circle"}
                title={incidentLabel(r.type)}
                detail={`${formatLabel(r.status)} · ${shortDate(r.created_at)}`}
                onPress={() => router.push(`/sos/${r.id}`)}
              />
            ))}
          </Divided>
        </Card>
      ) : null}
    </Screen>
  )
}
