import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, Card, Divided, Icon, LoadError, Notice, Pill, Row, Screen, SkeletonRows, Text, type as typeScale, useUi, type Tone } from "@workspace/mobile-ui"
import { OpsApiError } from "@workspace/ops-api-client"
import {
  createInFlightGuard,
  formatDateTime,
  formatKes,
  JOB_STATUS_LABEL,
  jobCounts,
  jobNeedsAttention,
  JOBS,
  jobsSummary,
  runOutcome,
  type JobHealthDto,
  type JobRunDto,
  type JobStatus,
} from "@workspace/ops-contracts"
import { useMemo, useState } from "react"
import { Alert, Pressable, View } from "react-native"

import { SectionLabel } from "@/components/app/section-label"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { formatOpsError } from "@/lib/format-error"
import { API_URL, useOpsClient } from "@/lib/ops-client"
import { usePageHeader } from "@/lib/page-header"
import { healthKey } from "@/lib/query-keys"
import { usePaystackBalance } from "@/lib/use-finance"

const TONE: Record<JobStatus, Tone> = { ok: "good", running: "neutral", failed: "bad", late: "review", none: "neutral" }

/** The gateway gave up waiting, or the connection dropped: the job itself may well be running. */
const unanswered = (error: unknown) => !(error instanceof OpsApiError) || [408, 502, 503, 504].includes(error.status)

/** The jobs Admobi runs by itself, and the services it depends on. Admins only, which `AccessGate` checks first. */
export default function HealthScreen() {
  usePageHeader("System health")
  const ui = useUi()
  const client = useOpsClient()
  const health = useQuery({ queryKey: healthKey, queryFn: () => client.health.get(), staleTime: 0, refetchInterval: 60_000 })
  const balance = usePaystackBalance()
  const refetch = () => {
    void health.refetch()
    void balance.refetch()
  }

  const jobs = [...(health.data?.jobs ?? [])].sort((a, b) => Number(jobNeedsAttention(b.status)) - Number(jobNeedsAttention(a.status)))
  const trouble = jobs.some((job) => jobNeedsAttention(job.status))

  return (
    <Screen refreshing={health.isRefetching} onRefresh={refetch}>
      <Text style={{ ...typeScale.body, color: ui.muted }}>The jobs Admobi runs by itself, and the services it depends on. Times are in Nairobi.</Text>
      {/* Also over figures we still have: they may be old. */}
      {health.error ? <LoadError message={formatOpsError(health.error, API_URL)} onRetry={refetch} /> : null}
      {health.data ? (
        <>
          <Notice tone={trouble ? "bad" : "good"} icon={trouble ? "alert-circle" : "check"} title={jobsSummary(jobs)} />
          <SectionLabel title="Scheduled jobs" />
          <Card flush>
            <Divided>
              {jobs.map((job) => (
                <JobRow key={job.key} job={job} reportOnly={job.key === "privacy_retention" && !health.data.privacyDeletes} />
              ))}
            </Divided>
          </Card>
          <SectionLabel title="Services" />
          <Card flush>
            <Divided>
              <Row
                title="Paystack"
                detail={balance.isError ? "It didn't answer when we asked for the balance." : balance.data ? `Balance ${formatKes(balance.data.balanceKes)}` : "Asking for the balance."}
                trailing={<Pill label={balance.isError ? "No answer" : balance.data ? "Reachable" : "Checking"} tone={balance.isError ? "bad" : balance.data ? "good" : "neutral"} />}
              />
              <SetUpRow name="Email" ready={health.data.services.email} />
              <SetUpRow name="Live updates" ready={health.data.services.live} />
            </Divided>
          </Card>
          <Text style={{ ...typeScale.meta, color: ui.muted }}>&ldquo;Set up&rdquo; means the settings are there. It doesn&apos;t prove the service is working.</Text>
        </>
      ) : health.error ? null : (
        <Card flush>
          <SkeletonRows count={7} lead="none" end="button" />
        </Card>
      )}
    </Screen>
  )
}

const SetUpRow = ({ name, ready }: { name: string; ready: boolean }) => (
  <Row title={name} trailing={<Pill label={ready ? "Set up" : "Not set up"} tone={ready ? "neutral" : "review"} />} />
)

function JobRow({ job, reportOnly }: { job: JobHealthDto; reportOnly: boolean }) {
  const ui = useUi()
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const guard = useMemo(() => createInFlightGuard(), [])
  const [open, setOpen] = useState(jobNeedsAttention(job.status))
  const [confirming, setConfirming] = useState(false)
  const { label, does, when } = JOBS[job.key]
  const last = job.runs[0]
  const meta = { ...typeScale.meta, color: ui.muted }

  const run = useMutation({
    mutationFn: () => client.health.runJob(job.key),
    // Finished isn't the same as fine: a step can fail while the rest completes. The row says which.
    onSuccess: () => Alert.alert(`${label} finished`, "The result is under System health."),
    onError: (error) =>
      Alert.alert(
        unanswered(error) ? "We didn't get an answer" : "That didn't work",
        unanswered(error) ? `${label} may still be running. Check its status here before you start it again.` : formatOpsError(error, API_URL),
      ),
    onSettled: () => {
      guard.finish()
      void queryClient.invalidateQueries({ queryKey: healthKey })
    },
  })

  return (
    <View>
      <Pressable
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${label}, ${JOB_STATUS_LABEL[job.status]}`}
        accessibilityHint={open ? "Hides the details" : "Shows the details"}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10, minHeight: 56, backgroundColor: pressed ? ui.hairline : undefined })}
      >
        <View style={{ flex: 1, gap: 1 }}>
          <Text style={typeScale.row}>{label}</Text>
          <Text style={meta}>{when}</Text>
        </View>
        <Pill label={JOB_STATUS_LABEL[job.status]} tone={TONE[job.status]} />
        <Icon name={open ? "chevron-up" : "chevron-down"} size={18} color={ui.faint} />
      </Pressable>
      {open ? (
        <View style={{ paddingHorizontal: 14, paddingBottom: 14, gap: 10 }}>
          <Text style={{ ...typeScale.body, color: ui.muted }}>{`${does}${reportOnly ? " It only reports for now: nothing is deleted until deleting is turned on." : ""}`}</Text>
          {last ? (
            <>
              <RunStrip runs={job.runs} />
              <LastRun run={last} />
            </>
          ) : null}
          <Button
            size="medium"
            kind="secondary"
            label={run.isPending ? "Running…" : "Run now"}
            accessibilityLabel={`Run ${label.toLowerCase()} now`}
            loading={run.isPending}
            disabled={job.status === "running"}
            onPress={() => setConfirming(true)}
          />
        </View>
      ) : null}
      <ConfirmDialog
        sends
        visible={confirming}
        title={`Run ${label.toLowerCase()} now?`}
        message={`This does the real work, not a test. ${does} It can take a few minutes.`}
        confirmLabel="Run now"
        onConfirm={() => {
          setConfirming(false)
          if (guard.tryStart()) run.mutate()
        }}
        onCancel={() => setConfirming(false)}
      />
    </View>
  )
}

/** The latest runs, oldest on the left. A failed one is also taller, so it doesn't rely on colour. */
function RunStrip({ runs }: { runs: JobRunDto[] }) {
  const ui = useUi()
  const outcomes = runs.map((run) => runOutcome(run)).reverse()
  const failed = outcomes.filter((outcome) => outcome === "failed").length
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`Last ${runs.length} runs: ${failed} failed`} style={{ flexDirection: "row", alignItems: "center", gap: 3, height: 20 }}>
      {outcomes.map((outcome, i) => (
        <View key={i} style={{ width: 8, height: outcome === "failed" ? 20 : 12, borderRadius: 2, backgroundColor: { ok: ui.good, failed: ui.bad, running: ui.faint }[outcome] }} />
      ))}
    </View>
  )
}

function LastRun({ run }: { run: JobRunDto }) {
  const ui = useUi()
  const outcome = runOutcome(run)
  const counts = jobCounts(run.summary)
  const meta = { ...typeScale.meta, color: ui.muted }
  return (
    <View style={{ gap: 4 }}>
      <Text style={meta}>{`Last run ${formatDateTime(run.started_at)}${run.trigger === "manual" ? ", started by hand" : ""}`}</Text>
      {outcome === "failed" ? <Text style={{ ...typeScale.body, color: ui.bad }}>{run.error ?? "It started but never finished, so it was probably cut off."}</Text> : null}
      {counts.map(([name, value]) => (
        <Text key={name} style={typeScale.meta}>{`${name}: ${value}`}</Text>
      ))}
      {counts.length === 0 && outcome === "ok" ? <Text style={meta}>Nothing needed doing.</Text> : null}
    </View>
  )
}
