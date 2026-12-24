import { Redirect } from "expo-router"
import { View } from "react-native"
import { Button, Card, Screen, TabHeader, Text, TourTarget, type, useUi } from "@workspace/mobile-ui"

import { DeliveriesLoading } from "@/components/app/skeleton"
import { withProfileGate } from "@/components/profile-setup/with-profile-gate"
import { SampleTag } from "@/components/ui/sample-tag"
import { usePlatformFlags } from "@/lib/flags"

const SAMPLE_JOBS = [
  { id: "1", pickup: "Sarit Centre, Westlands", dropoff: "Kilimani, Wood Ave", fee: "KES 350" },
  { id: "2", pickup: "CBD, Kimathi St", dropoff: "Lavington Mall", fee: "KES 420" },
]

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
      {SAMPLE_JOBS.map((job) => (
        <TourTarget key={job.id} id={`deliveries-job-${job.id}`}>
          <Card>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <View style={{ gap: 1 }}>
                <Text style={{ ...type.meta, color: ui.muted }}>You&apos;d earn</Text>
                <Text style={type.section}>{job.fee}</Text>
              </View>
              <SampleTag />
            </View>
            <View>
              <Stop label="Pick up" place={job.pickup} />
              <Stop label="Drop off" place={job.dropoff} last />
            </View>
            <Button kind="secondary" size="medium" label="Accept job · not live yet" disabled />
          </Card>
        </TourTarget>
      ))}
      <View style={{ height: 60 }} />
    </Screen>
  )
}

export default withProfileGate(DeliveriesScreen, DeliveriesLoading)
