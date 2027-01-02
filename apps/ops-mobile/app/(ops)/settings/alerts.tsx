import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, Card, Divided, LoadError, Row, Screen, SkeletonRows, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { isAlwaysOn, OPS_ALERTS, type AlertChannel, type AlertPreferenceInput, type MyAlertDto, type MyAlertsDto } from "@workspace/ops-contracts"
import { Alert, Linking, Switch, View } from "react-native"

import { SectionLabel } from "@/components/app/section-label"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsAuthReady, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"

const ALERTS_KEY = ["ops-my-alerts"]
const CHANNELS: { channel: AlertChannel; label: string }[] = [
  { channel: "push", label: "Phone" },
  { channel: "email", label: "Email" },
]

/** What reaches this person, and how. Open to all staff; the API decides which alerts their role gets. */
export default function MyAlertsScreen() {
  usePageHeader("My alerts")
  const ui = useUi()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const mine = useQuery({ queryKey: ALERTS_KEY, queryFn: () => client.alerts.mine(), enabled: useOpsAuthReady(), staleTime: 0 })
  const refetch = () => void mine.refetch()

  const set = ({ type, channel, enabled }: AlertPreferenceInput) =>
    queryClient.setQueryData<MyAlertsDto>(ALERTS_KEY, (old) => old && { ...old, alerts: old.alerts.map((alert) => (alert.type === type ? { ...alert, [channel]: enabled } : alert)) })

  const save = useMutation({
    mutationFn: (choice: AlertPreferenceInput) => client.alerts.update(choice),
    // One at a time, in the order they were tapped: flipping a switch twice must end on the second.
    scope: { id: "my-alerts" },
    onMutate: async (choice) => {
      await queryClient.cancelQueries({ queryKey: ALERTS_KEY })
      set(choice)
    },
    onError: (error, choice) => {
      // Only this switch goes back: another may have been flipped meanwhile.
      set({ ...choice, enabled: !choice.enabled })
      Alert.alert("That didn't save", formatOpsError(error, API_URL))
    },
  })

  const test = useMutation({
    mutationFn: (channel: AlertChannel) => client.alerts.sendTest(channel),
    onSuccess: ({ sentTo }) => Alert.alert("Test sent", `It went to ${sentTo}.`),
    onError: (error) => Alert.alert("The test didn't send", formatOpsError(error, API_URL)),
  })
  const testButton = (channel: AlertChannel) => (
    <Button
      sends
      size="medium"
      kind="secondary"
      label="Send a test"
      accessibilityLabel={`Send me a test by ${channel === "push" ? "phone" : "email"}`}
      loading={test.isPending && test.variables === channel}
      disabled={test.isPending}
      onPress={() => test.mutate(channel)}
    />
  )

  return (
    <Screen refreshing={mine.isRefetching} onRefresh={refetch}>
      <Text style={{ ...typeScale.body, color: ui.muted }}>What reaches you, and how. This changes your alerts only. You see the ones your role covers.</Text>
      {mine.error ? <LoadError message={formatOpsError(mine.error, API_URL)} onRetry={refetch} /> : null}
      {mine.data ? (
        <>
          <Card flush>
            <Divided>
              {mine.data.alerts.map((alert) => (
                <AlertChoices key={alert.type} alert={alert} onChange={save.mutate} />
              ))}
            </Divided>
          </Card>
          <SectionLabel title="Where they go" />
          <Card flush>
            <Divided inset={62}>
              {mine.data.phones === 0 ? (
                <Row icon="smartphone" title="No phone is set up" detail="Allow notifications for Admobi Ops in your phone's settings, then open the app again." onPress={() => void Linking.openSettings()} />
              ) : (
                <Row icon="smartphone" title="Phone" detail={`${mine.data.phones} ${mine.data.phones === 1 ? "phone" : "phones"} signed in to the ops app`} trailing={testButton("push")} />
              )}
              <Row icon="mail" title="Email" detail={mine.data.email} trailing={testButton("email")} />
            </Divided>
          </Card>
        </>
      ) : mine.error ? null : (
        <Card flush>
          <SkeletonRows count={6} lead="none" end="button" />
        </Card>
      )}
    </Screen>
  )
}

function AlertChoices({ alert, onChange }: { alert: MyAlertDto; onChange: (choice: AlertPreferenceInput) => void }) {
  const ui = useUi()
  const { label, about } = OPS_ALERTS[alert.type]
  return (
    <View style={{ paddingHorizontal: 14, paddingVertical: 12, gap: 4 }}>
      <Text style={typeScale.row}>{label}</Text>
      <Text style={{ ...typeScale.meta, color: ui.muted }}>{about}</Text>
      {CHANNELS.map(({ channel, label: way }) => {
        const enabled = alert[channel]
        // Never sent that way, or not to this role.
        if (enabled === null) return null
        return (
          <View key={channel} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 }}>
            <Text style={typeScale.body}>{way}</Text>
            {isAlwaysOn(alert.type, channel) ? (
              <Text style={{ ...typeScale.meta, color: ui.muted }}>Always on</Text>
            ) : (
              <Switch
                value={enabled}
                onValueChange={(on) => onChange({ type: alert.type, channel, enabled: on })}
                accessibilityLabel={`${label} by ${way.toLowerCase()}`}
                trackColor={{ true: ui.good, false: ui.border }}
                thumbColor={ui.card}
                ios_backgroundColor={ui.border}
              />
            )}
          </View>
        )
      })}
    </View>
  )
}
