import { Redirect } from "expo-router"
import { View } from "react-native"
import { Button, Card, CardHeader, EmptyState, Screen, TabHeader, Text, TourTarget, type, useUi } from "@workspace/mobile-ui"
import { SAMPLE_DELIVERY_JOBS } from "@workspace/ops-contracts/driver-sample"

import { DeliveriesLoading } from "@/components/app/skeleton"
import { withProfileGate } from "@/components/profile-setup/with-profile-gate"
import { SampleTag } from "@/components/ui/sample-tag"
import { formatKes } from "@/lib/driver-payouts"
import { usePlatformFlags } from "@/lib/flags"

const AVERAGE_FEE = Math.round(SAMPLE_DELIVERY_JOBS.reduce((sum, job) => sum + job.feeKes, 0) / SAMPLE_DELIVERY_JOBS.length)

function Figure({ label, value, sample = false }: { label: string; value: string; sample?: boolean }) {
  const ui = useUi()
  return (
    <View style={{ width: "47%", flexGrow: 1, gap: 2 }} accessible>
      <Text style={{ ...type.meta, color: ui.muted }}>{label}</Text>
      <Text style={type.section}>{value}</Text>
      {sample ? (
        <View style={{ alignSelf: "flex-start" }}>
          <SampleTag />
        </View>
      ) : null}
    </View>
  )
}

function Stop({ label, place, last }: { label: string; place: string; last?: boolean }) {
  const ui = useUi()
  return (
    <View style={{ flexDirection: "row", gap: 12 }}>
      <View style={{ width: 14, alignItems: "center", paddingTop: 5 }}>
        <View style={{ width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: ui.ink, backgroundColor: last ? undefined : ui.ink }} />
        {last ? null : <View style={{ flex: 1, width: 2, marginTop: 2, backgroundColor: ui.track }} />}
      </View>
      <View style={{ flex: 1, gap: 1, paddingBottom: last ? 0 : 14 }}>
        <Text style={{ ...type.meta, color: ui.muted }}>{label}</Text>
        <Text style={type.row}>{place}</Text>
      </View>
    </View>
  )
}

/** Behind the `deliveries` platform flag: a preview of jobs, every figure a tagged sample. */
function DeliveriesScreen() {
  const ui = useUi()
  const flags = usePlatformFlags()
  // A shared link should land on what's live right now, as driver-web's /deliveries does.
  if (!flags.deliveries) return <Redirect href="/" />
  return (
    <Screen header={<TabHeader title="Deliveries" />}>
      <Text style={{ ...type.body, color: ui.muted }}>
        A preview of how jobs will look: pick up near you, carry it alongside your screen, and get paid on top of your ads. None of
        these are real yet.
      </Text>
      <Card>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
          <Figure label="Jobs near you" value={String(SAMPLE_DELIVERY_JOBS.length)} sample />
          <Figure label="Average fee" value={formatKes(AVERAGE_FEE)} sample />
          <Figure label="Completed" value="0" />
          <Figure label="Earned from deliveries" value={formatKes(0)} />
        </View>
      </Card>
      {SAMPLE_DELIVERY_JOBS.map((job) => (
        <TourTarget key={job.id} id={`deliveries-job-${job.id}`}>
          <Card>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <View style={{ gap: 1 }}>
                <Text style={{ ...type.meta, color: ui.muted }}>You&apos;d earn</Text>
                <Text style={type.section}>{formatKes(job.feeKes)}</Text>
              </View>
              <SampleTag />
            </View>
            <Text style={type.body}>
              {job.window} · {job.km} km
            </Text>
            <View>
              <Stop label="Pick up" place={job.pickup} />
              <Stop label="Drop off" place={job.dropoff} last />
            </View>
            <Button kind="secondary" size="medium" label="Accept job · not live yet" disabled />
          </Card>
        </TourTarget>
      ))}
      <Card flush>
        <CardHeader title="Job history" />
        <EmptyState icon="package" title="No completed deliveries yet" detail="Once jobs start, each one you finish shows here with its fee." />
      </Card>
      <View style={{ height: 60 }} />
    </Screen>
  )
}

export default withProfileGate(DeliveriesScreen, DeliveriesLoading)
