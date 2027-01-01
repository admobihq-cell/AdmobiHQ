"use client"

import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronDown } from "lucide-react"
import { toast } from "sonner"
import {
  JOB_STATUS_LABEL,
  jobNeedsAttention,
  JOBS,
  runOutcome,
  type JobHealthDto,
  type JobRunDto,
  type JobStatus,
} from "@workspace/ops-contracts"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { StatusPill, type StatusTone } from "@workspace/ui/components/dashboard/status-pill"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { cn } from "@workspace/ui/lib/utils"

import { usePaystackBalance } from "@/components/finances/paystack-balance-tile"
import { formatWhen } from "@/lib/format-when"
import { useOpsClient } from "@/lib/ops-client"

const HEALTH_KEY = ["ops-health"]
const RUNS_SHOWN = 14
const TONE: Record<JobStatus, StatusTone> = { ok: "good", running: "neutral", failed: "serious", late: "warning", none: "neutral" }
const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Try again.")

export function SystemHealthView() {
  const client = useOpsClient()
  const health = useQuery({ queryKey: HEALTH_KEY, queryFn: () => client.health.get(), refetchInterval: 60_000 })
  const balance = usePaystackBalance()

  const jobs = [...(health.data?.jobs ?? [])].sort((a, b) => Number(jobNeedsAttention(b.status)) - Number(jobNeedsAttention(a.status)))
  const troubled = jobs.filter((job) => jobNeedsAttention(job.status))

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold tracking-tight">Health</h2>
        <p className="max-w-2xl text-sm text-muted-foreground">
          The jobs Admobi runs by itself, and the services it depends on. Times are in Nairobi.
        </p>
      </div>

      {health.data ? (
        <>
          <p role="status" className="flex items-start gap-2 text-sm font-medium">
            <span aria-hidden className={cn("mt-1.5 size-2 shrink-0 rounded-full", troubled.length > 0 ? "bg-destructive" : "bg-green-600")} />
            {summaryLine(troubled, jobs)}
          </p>
          <section aria-labelledby="jobs-title" className="space-y-3">
            <h3 id="jobs-title" className="text-sm font-semibold">
              Scheduled jobs
            </h3>
            <Card className="gap-0 divide-y py-0">
              {jobs.map((job) => (
                <JobRow key={job.key} job={job} reportOnly={job.key === "privacy_retention" && !health.data.privacyDeletes} />
              ))}
            </Card>
          </section>
          <section aria-labelledby="services-title" className="space-y-3">
            <h3 id="services-title" className="text-sm font-semibold">
              Services
            </h3>
            <Card className="gap-0 divide-y py-0">
              <ServiceRow
                name="Paystack"
                about="Asked just now for the balance."
                tone={balance === "Unavailable" ? "serious" : balance === "…" ? "neutral" : "good"}
                state={balance === "Unavailable" ? "No answer" : balance === "…" ? "Checking" : `Reachable · ${balance}`}
              />
              <SetUpRow name="Email" ready={health.data.services.email} />
              <SetUpRow name="Live updates" ready={health.data.services.live} />
            </Card>
            <p className="text-xs text-muted-foreground">
              &ldquo;Set up&rdquo; means the settings are there. It doesn&apos;t prove the service is working.
            </p>
          </section>
        </>
      ) : health.isError ? (
        <Card className="items-start gap-3 p-5">
          <p role="alert" className="text-sm">
            Couldn&apos;t load this. {messageOf(health.error)}
          </p>
          <Button variant="outline" onClick={() => void health.refetch()}>
            Try again
          </Button>
        </Card>
      ) : (
        <div className="space-y-3" aria-label="Loading">
          <Skeleton className="h-5 w-56" />
          <Skeleton className="h-80 w-full" />
        </div>
      )}
    </div>
  )
}

function summaryLine(troubled: JobHealthDto[], jobs: JobHealthDto[]): string {
  if (troubled.length > 0) {
    const names = troubled.map((job) => `${JOBS[job.key].label} ${job.status === "late" ? "is late" : "failed"}`).join(", ")
    return `${troubled.length} ${troubled.length === 1 ? "job needs" : "jobs need"} attention: ${names}`
  }
  return jobs.some((job) => job.status === "none") ? "Nothing has failed. Some jobs haven't run yet." : "Every scheduled job is running on time."
}

function JobRow({ job, reportOnly }: { job: JobHealthDto; reportOnly: boolean }) {
  const [open, setOpen] = useState(jobNeedsAttention(job.status))
  const [confirming, setConfirming] = useState(false)
  const client = useOpsClient()
  const queryClient = useQueryClient()
  const { label, does, when } = JOBS[job.key]
  const last = job.runs[0]

  const run = useMutation({
    mutationFn: () => client.health.runJob(job.key),
    // Finished isn't the same as fine: a step can fail while the rest completes. The row says which.
    onSuccess: () => toast.success(`${label} finished`),
    onError: (error) => toast.error(messageOf(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: HEALTH_KEY }),
  })

  return (
    <div className="p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-52">
          <h4 className="text-sm font-medium">{label}</h4>
          <p className="text-xs text-muted-foreground">{when}</p>
        </div>
        <RunStrip runs={job.runs} />
        <div className="w-24">
          <StatusPill tone={TONE[job.status]}>{JOB_STATUS_LABEL[job.status]}</StatusPill>
        </div>
        <p className="w-40 text-sm text-muted-foreground">{last ? formatWhen(new Date(last.started_at)) : "–"}</p>
        <Button variant="ghost" size="sm" aria-expanded={open} aria-label={`Details for ${label}`} onClick={() => setOpen(!open)}>
          <ChevronDown aria-hidden className={cn("size-4 transition-transform", open && "rotate-180")} />
        </Button>
      </div>

      {open ? (
        <div className="mt-3 space-y-3 text-sm">
          <p className="max-w-2xl text-muted-foreground">
            {does}
            {reportOnly ? " It only reports for now: nothing is deleted until deleting is turned on." : ""}
          </p>
          {last ? <LastRun run={last} /> : null}
          <Button variant="outline" size="sm" disabled={run.isPending || job.status === "running"} onClick={() => setConfirming(true)}>
            {run.isPending ? "Running…" : "Run now"}
          </Button>
        </div>
      ) : null}

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Run {label.toLowerCase()} now?</AlertDialogTitle>
            <AlertDialogDescription>
              This does the real work, not a test. {does} It can take a few minutes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => run.mutate()}>Run now</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

const BLOCK: Record<JobRunDto["status"], string> = { ok: "bg-green-600/70", failed: "bg-destructive", running: "bg-muted-foreground/50" }

/** Oldest on the left. A failed run is also taller, so it doesn't rely on colour. */
function RunStrip({ runs }: { runs: JobRunDto[] }) {
  const outcomes = runs.map((run) => runOutcome(run)).reverse()
  const failed = outcomes.filter((outcome) => outcome === "failed").length
  return (
    <div role="img" aria-label={`Last ${runs.length} runs: ${failed} failed`} className="flex h-5 items-center gap-0.5">
      {Array.from({ length: RUNS_SHOWN - runs.length }, (_, i) => (
        <span key={`empty-${i}`} className="h-3 w-1.5 rounded-sm bg-muted" />
      ))}
      {outcomes.map((outcome, i) => (
        <span key={i} className={cn("w-1.5 rounded-sm", outcome === "failed" ? "h-5" : "h-3", BLOCK[outcome])} />
      ))}
    </div>
  )
}

function LastRun({ run }: { run: JobRunDto }) {
  const outcome = runOutcome(run)
  const counts = flatten(run.summary)
  return (
    <div className="space-y-2">
      {outcome === "failed" ? (
        <p className="break-words text-destructive">{run.error ?? "It started but never finished, so it was probably cut off."}</p>
      ) : null}
      {counts.length > 0 ? (
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
          {counts.map(([name, value]) => (
            <div key={name} className="flex gap-1.5">
              <dt className="shrink-0 text-muted-foreground">{name}</dt>
              <dd className="font-medium tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      ) : outcome === "ok" ? (
        <p className="text-xs text-muted-foreground">Nothing needed doing.</p>
      ) : null}
      {run.trigger === "manual" ? <p className="text-xs text-muted-foreground">Started by hand.</p> : null}
    </div>
  )
}

/** The counts a job returned that aren't zero, as "payments settled: 3", and its notes. What failed is shown above them. */
function flatten(value: unknown, prefix = ""): [string, string][] {
  if (typeof value === "number") return value === 0 ? [] : [[prefix, value.toLocaleString("en-KE")]]
  if (Array.isArray(value)) return value.length > 0 && value.every((note) => typeof note === "string") ? [[prefix, value.join("; ")]] : []
  if (!value || typeof value !== "object") return []
  return Object.entries(value).flatMap(([key, inner]) =>
    key === "failedSteps" ? [] : flatten(inner, `${prefix} ${key.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()}`.trim()),
  )
}

function ServiceRow({ name, about, tone, state }: { name: string; about?: string; tone: StatusTone; state: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div>
        <p className="text-sm font-medium">{name}</p>
        {about ? <p className="text-xs text-muted-foreground">{about}</p> : null}
      </div>
      <StatusPill tone={tone}>{state}</StatusPill>
    </div>
  )
}

const SetUpRow = ({ name, ready }: { name: string; ready: boolean }) => (
  <ServiceRow name={name} tone={ready ? "neutral" : "warning"} state={ready ? "Set up" : "Not set up"} />
)
