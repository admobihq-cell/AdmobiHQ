import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, Card, Divided, Notice, Row, Screen, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { OpsApiError } from "@workspace/ops-api-client"
import {
  SAFETY_INCIDENT_TYPES,
  createInFlightGuard,
  moneyOutcomeUnknown,
  type SafetyIncidentLogInput,
  type SosDriverMatchDto,
} from "@workspace/ops-contracts"
import * as Crypto from "expo-crypto"
import { useRouter } from "expo-router"
import { useMemo, useRef, useState } from "react"
import { View } from "react-native"

import { PickerField } from "@/components/finances/picker-field"
import { Field, Label } from "@/components/ui"
import { SearchBox } from "@/components/ui/search-box"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { sentence } from "@/lib/sentence"
import { useLeaveGuard } from "@/lib/use-leave-guard"
import { useSearch } from "@/lib/use-search"

const EMPTY = { name: "", phone: "", type: "", description: "", place: "" }

/** What staff fill in while a driver is on the phone. */
export default function LogSosScreen() {
  usePageHeader("Log an SOS")
  const ui = useUi()
  const client = useOpsClient()
  const router = useRouter()
  const queryClient = useQueryClient()
  const guard = useMemo(() => createInFlightGuard(), [])
  const search = useSearch()
  const [driver, setDriver] = useState<SosDriverMatchDto | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [openReport, setOpenReport] = useState<number | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  // Sending the same thing again files one emergency. Once anything is changed it is a new one: it may be another caller.
  const attempt = useRef({ id: "", content: "" })

  const matches = useQuery({
    queryKey: ["safety", "drivers", search.query],
    queryFn: ({ signal }) => client.safety.searchDrivers(search.query, signal),
    enabled: !driver && search.query.length >= 2,
    // Names and numbers looked up for one call aren't worth keeping on the phone.
    gcTime: 0,
  })

  const leave = useLeaveGuard(driver !== null || Object.values(form).some(Boolean), "This SOS hasn't been logged yet.")
  const set = (change: Partial<typeof EMPTY>) => setForm((now) => ({ ...now, ...change }))
  const pick = (next: SosDriverMatchDto | null) => {
    setDriver(next)
    search.setText("")
    setOpenReport(next?.open_incident_id ?? null)
    // A number already typed is the one they're calling from: keep it over the one on file.
    const typed = form.phone.trim() && form.phone !== driver?.phone ? form.phone : null
    set({ name: next?.name ?? "", phone: typed ?? next?.phone ?? "" })
  }

  const log = useMutation({
    mutationFn: (body: SafetyIncidentLogInput) => client.safety.log(body),
    onSuccess: (incident) => {
      void queryClient.invalidateQueries({ queryKey: ["safety"] })
      leave()
      router.replace(`/(ops)/sos/${incident.id}`)
    },
    onError: (failure) => {
      const status = failure instanceof OpsApiError ? failure.status : null
      const body = failure instanceof OpsApiError ? (failure.body as { open_incident_id?: number } | undefined) : undefined
      if (status === 409 && body?.open_incident_id) return setOpenReport(body.open_incident_id)
      setProblem(
        moneyOutcomeUnknown(status)
          ? "We didn't get an answer, so this may not be saved. Press Log SOS again. It won't be filed twice."
          : status === 404
            ? "We couldn't find that driver. Choose them again, or type their name and number."
            : formatOpsError(failure, API_URL),
      )
    },
    onSettled: () => guard.finish(),
  })
  const busy = log.isPending

  const submit = () => {
    if (!driver && !form.name.trim() && !form.phone.trim()) return setProblem("Find the driver, or add a name or phone number.")
    if (!form.type) return setProblem("Choose what happened.")
    if (!guard.tryStart()) return
    setProblem(null)
    const content = {
      driver_profile_id: driver?.driver_profile_id,
      driver_name: form.name.trim() || undefined,
      driver_phone: form.phone.trim() || undefined,
      type: form.type as SafetyIncidentLogInput["type"],
      description: form.description.trim() || undefined,
      reported_place: form.place.trim() || undefined,
    }
    const key = JSON.stringify(content)
    if (attempt.current.content !== key) attempt.current = { id: Crypto.randomUUID(), content: key }
    log.mutate({ ...content, client_request_id: attempt.current.id, confirmed: openReport !== null })
  }

  const found = matches.data?.items ?? []
  return (
    <Screen
      footer={
        <View style={{ flex: 1, gap: 8 }}>
          {/* Beside the button, because the field at fault can be scrolled out of sight. */}
          {problem ? (
            <Text accessibilityRole="alert" style={{ ...typeScale.meta, color: ui.bad }}>
              {problem}
            </Text>
          ) : null}
          {openReport ? (
            // Around the notice, which is itself a button.
            <View accessibilityRole="alert" accessibilityLiveRegion="assertive">
              <Notice
                icon="alert-triangle"
                title="This driver already has an open report"
                detail={`Open SOS #${openReport}, or log another if this is a new emergency.`}
                onPress={() => router.push(`/(ops)/sos/${openReport}`)}
              />
            </View>
          ) : null}
          <Button label={openReport ? "Log another SOS" : "Log SOS"} loading={busy} onPress={submit} />
        </View>
      }
    >
      <Text style={{ ...typeScale.meta, color: ui.muted }}>For a driver who phones. If anyone is in danger, tell them to call 999 first.</Text>

      {driver ? (
        <Card flush>
          <Row
            title={driver.name ?? "Unnamed driver"}
            detail="They will see this report in their app, without your name."
            trailing={<Button size="medium" kind="secondary" label="Change" disabled={busy} onPress={() => pick(null)} />}
          />
        </Card>
      ) : (
        <View style={{ gap: 8 }}>
          <SearchBox value={search.text} onChange={search.setText} placeholder="Find the driver by name or phone" />
          {search.query.length < 2 ? null : found.length > 0 ? (
            <Card flush>
              <Divided>
                {found.map((match) => (
                  <Row
                    key={match.driver_profile_id}
                    title={match.name ?? "Unnamed driver"}
                    detail={[match.phone ?? "No number on file", match.open_incident_id ? `open SOS #${match.open_incident_id}` : null].filter(Boolean).join(" · ")}
                    detailTone={match.open_incident_id ? "bad" : undefined}
                    onPress={busy ? undefined : () => pick(match)}
                  />
                ))}
              </Divided>
            </Card>
          ) : (
            <Text style={{ ...typeScale.meta, color: matches.error ? ui.bad : ui.muted }}>
              {matches.error ? "Couldn't search. Type their name and number below." : matches.data ? "No driver found. Type their name and number below." : "Searching…"}
            </Text>
          )}
        </View>
      )}

      <View>
        <Label>Name</Label>
        <Field value={form.name} onChangeText={(name) => set({ name })} accessibilityLabel="Name" autoCapitalize="words" maxLength={120} editable={!busy} />
      </View>
      <View>
        <Label>Number to call back</Label>
        <Field
          value={form.phone}
          onChangeText={(phone) => {
            set({ phone })
            // A different number may have no open report: the API checks again.
            setOpenReport(driver?.open_incident_id ?? null)
          }}
          accessibilityLabel="Number to call back"
          keyboardType="phone-pad"
          maxLength={40}
          editable={!busy}
        />
      </View>
      <PickerField
        label="What happened"
        placeholder="Choose one"
        options={SAFETY_INCIDENT_TYPES.map((type) => ({ value: type, label: sentence(type) }))}
        value={form.type}
        onSelect={(type) => set({ type })}
        disabled={busy}
      />
      <View>
        <Label>Where they are (optional)</Label>
        <Field value={form.place} onChangeText={(place) => set({ place })} placeholder="Road, landmark or area" accessibilityLabel="Where they are" autoCapitalize="sentences" maxLength={300} editable={!busy} />
      </View>
      <View>
        <Label>What they said (optional)</Label>
        <Field value={form.description} onChangeText={(description) => set({ description })} accessibilityLabel="What they said" autoCapitalize="sentences" multiline maxLength={2000} editable={!busy} />
      </View>
    </Screen>
  )
}
