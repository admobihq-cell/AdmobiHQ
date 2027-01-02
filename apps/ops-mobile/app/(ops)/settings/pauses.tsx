import { Button, Card, LoadError, Pill, Screen, SkeletonRows, Text, type as typeScale, useUi } from "@workspace/mobile-ui"
import { canResume, formatDateTime, isPauseOverdue, PAUSE_COPY, type PauseDto } from "@workspace/ops-contracts"
import { useState } from "react"
import { View } from "react-native"

import { PauseSheet } from "@/components/settings/pause-sheet"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsAccess } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { usePauses } from "@/lib/use-pauses"

/** Stops part of Admobi for everyone. Anyone with `flags` can pause; starting money again needs that money's permission too. */
export default function PausesScreen() {
  usePageHeader("Pause switches")
  const ui = useUi()
  const query = usePauses()
  const [open, setOpen] = useState<PauseDto | null>(null)
  const refetch = () => void query.refetch()

  return (
    <>
      <Screen refreshing={query.isRefetching} onRefresh={refetch}>
        <Text style={{ ...typeScale.body, color: ui.muted }}>Stop part of Admobi for everyone. It takes effect straight away, and the team is told by email.</Text>
        {query.error ? <LoadError message={formatOpsError(query.error, API_URL)} onRetry={refetch} /> : null}
        {query.data ? (
          query.data.map((pause) => <Switch key={pause.key} pause={pause} onPress={() => setOpen(pause)} />)
        ) : query.error ? null : (
          <Card flush>
            <SkeletonRows count={4} lead="none" end="button" />
          </Card>
        )}
      </Screen>
      {open ? <PauseSheet pause={open} onClose={() => setOpen(null)} /> : null}
    </>
  )
}

function Switch({ pause, onPress }: { pause: PauseDto; onPress: () => void }) {
  const ui = useUi()
  const access = useOpsAccess()
  const copy = PAUSE_COPY[pause.key]
  const resumable = canResume(access, pause.key)
  const meta = { ...typeScale.meta, color: ui.muted }
  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Text style={{ ...typeScale.card, flex: 1 }} accessibilityRole="header">
          {copy.label}
        </Text>
        <Pill label={pause.paused ? "Paused" : "Running"} tone={!pause.paused ? "good" : isPauseOverdue(pause) ? "bad" : "review"} />
      </View>
      <Text style={{ ...typeScale.body, color: ui.muted }}>{copy.stops}</Text>
      {pause.paused ? (
        <>
          <Text style={typeScale.body}>{`Why: ${pause.reason ?? "No reason given"}`}</Text>
          <Text style={typeScale.body}>{`People see: ${pause.message}`}</Text>
        </>
      ) : null}
      {pause.changed_by_email && pause.changed_at ? (
        <Text style={meta}>
          {`${pause.paused ? "Paused" : "Last resumed"} by ${pause.changed_by_email} · ${formatDateTime(pause.changed_at)}${pause.remind_at ? ` · Reminder ${formatDateTime(pause.remind_at)}` : ""}`}
        </Text>
      ) : null}
      {pause.paused && !resumable ? (
        <Text style={meta}>Your role can&apos;t start this again. Ask an admin.</Text>
      ) : (
        <Button
          size="medium"
          kind={pause.paused ? "primary" : "secondary"}
          label={pause.paused ? "Resume" : "Pause"}
          accessibilityLabel={`${pause.paused ? "Resume" : "Pause"} ${copy.label.toLowerCase()}`}
          onPress={onPress}
        />
      )}
    </Card>
  )
}
