import { nairobiDay } from "./analytics"

/** The API's scheduled jobs. `schedules` are UTC and must match apps/api/vercel.json (tested there). */
export const JOB_KEYS = [
  "finance_daily",
  "push_receipts",
  "holiday_greetings",
  "lifecycle_daily",
  "booking_reminders",
  "reports_daily",
  "privacy_retention",
] as const
export type JobKey = (typeof JOB_KEYS)[number]

type Job = { label: string; does: string; path: string; schedules: readonly string[]; when: string }

export const JOBS: Record<JobKey, Job> = {
  finance_daily: {
    label: "Nightly finance",
    does: "Checks unfinished payments, records ad spend and looks for refunds and disputes.",
    path: "/v1/cron/finance-daily",
    schedules: ["30 21 * * *"],
    when: "Every day at 00:30",
  },
  push_receipts: {
    label: "Push receipts",
    does: "Checks which phone notifications arrived.",
    path: "/v1/push-receipts/check",
    schedules: ["0 3 * * *"],
    when: "Every day at 06:00",
  },
  holiday_greetings: {
    label: "Holiday greetings",
    does: "Sends today's holiday greeting, and reminds ops to confirm dates that depend on the moon.",
    path: "/v1/cron/holiday-greetings",
    // Each finishes what the one before couldn't, or does its work if it never ran.
    schedules: ["0 5 * * *", "0 8 * * *", "0 11 * * *", "0 14 * * *"],
    when: "Every day at 08:00, 11:00, 14:00 and 17:00",
  },
  lifecycle_daily: {
    label: "Campaign messages",
    does: "Tells customers when a campaign starts, is about to end or has ended, and asks for feedback.",
    path: "/v1/cron/lifecycle-daily",
    schedules: ["30 5 * * *"],
    when: "Every day at 08:30",
  },
  booking_reminders: {
    label: "Booking reminders",
    does: "Reminds customers to pay or send artwork, and closes artwork changes whose campaign has ended.",
    path: "/v1/cron/booking-reminders",
    schedules: ["0 6 * * *"],
    when: "Every day at 09:00",
  },
  reports_daily: {
    label: "Automatic reports",
    does: "Emails the monthly and end-of-campaign reports that are due.",
    path: "/v1/cron/reports-daily",
    schedules: ["30 6 * * *"],
    when: "Every day at 09:30",
  },
  privacy_retention: {
    label: "Privacy clean-up",
    does: "Removes old personal data the privacy policy says we don't keep.",
    path: "/v1/cron/privacy-retention",
    schedules: ["0 1 * * 0"],
    when: "Sundays at 04:00",
  },
}

/** Vercel may start a job late, up to an hour on some plans. */
const LATE_AFTER_MS = 2 * 3_600_000
/** Longer than any job is allowed to run (300 seconds), so one still "running" was cut off. */
export const JOB_STUCK_MS = 10 * 60_000

export type JobRunDto = {
  id: number
  trigger: "schedule" | "manual"
  started_at: string
  finished_at: string | null
  status: "running" | "ok" | "failed"
  error: string | null
  summary: unknown
}

export type JobStatus = "ok" | "running" | "failed" | "late" | "none"
export const JOB_STATUS_LABEL: Record<JobStatus, string> = { ok: "OK", running: "Running", failed: "Failed", late: "Late", none: "No runs yet" }

export type JobHealthDto = { key: JobKey; status: JobStatus; /** Newest first. */ runs: JobRunDto[] }

export type SystemHealthDto = {
  jobs: JobHealthDto[]
  /** Whether the settings exist, which is all this can know: not that the service works. */
  services: { email: boolean; live: boolean }
  /** Privacy clean-up deletes only when this is on; otherwise it reports what it would delete. */
  privacyDeletes: boolean
}

/** When a job was last meant to start. Handles "minute hour * * day", the only form we schedule. */
export function lastDueAt(schedule: string, now: Date): Date {
  const [minute, hour, , , weekday] = schedule.split(" ")
  const due = new Date(now)
  due.setUTCHours(Number(hour), Number(minute), 0, 0)
  while (due > now || (weekday !== "*" && due.getUTCDay() !== Number(weekday))) due.setUTCDate(due.getUTCDate() - 1)
  return due
}

/** What one run came to. A run that never finished was cut off, so it failed. */
export function runOutcome(run: Pick<JobRunDto, "status" | "started_at">, now: Date = new Date()): JobRunDto["status"] {
  return run.status === "running" && now.getTime() - new Date(run.started_at).getTime() > JOB_STUCK_MS ? "failed" : run.status
}

export function jobStatus(key: JobKey, runs: readonly JobRunDto[], now: Date = new Date()): JobStatus {
  const latest = runs[0]
  if (!latest) return "none"
  const outcome = runOutcome(latest, now)
  if (outcome !== "ok") return outcome
  // The last time it should surely have started by now. A job with several times a day is late for any of them.
  const surely = new Date(now.getTime() - LATE_AFTER_MS)
  return JOBS[key].schedules.some((schedule) => new Date(latest.started_at) < lastDueAt(schedule, surely)) ? "late" : "ok"
}

/** Whether a job is scheduled again later today, in Nairobi. A start within an hour of a due time is that run: Vercel may be late. */
export function jobRunsAgainToday(key: JobKey, now: Date): boolean {
  return JOBS[key].schedules.some((schedule) => {
    const next = new Date(now)
    next.setUTCHours(Number(schedule.split(" ")[1]), 0, 0, 0)
    if (next <= now) next.setUTCDate(next.getUTCDate() + 1)
    return nairobiDay(next) === nairobiDay(now)
  })
}

export const jobNeedsAttention = (status: JobStatus) => status === "failed" || status === "late"

/** One line for all of them: what needs attention, or that nothing does. */
export function jobsSummary(jobs: readonly JobHealthDto[]): string {
  const troubled = jobs.filter((job) => jobNeedsAttention(job.status))
  if (troubled.length > 0) {
    const names = troubled.map((job) => `${JOBS[job.key].label} ${job.status === "late" ? "is late" : "failed"}`).join(", ")
    return `${troubled.length} ${troubled.length === 1 ? "job needs" : "jobs need"} attention: ${names}`
  }
  return jobs.some((job) => job.status === "none") ? "Nothing has failed. Some jobs haven't run yet." : "Every scheduled job is running on time."
}

/** The counts a job returned that aren't zero, as "payments settled: 3", and its notes. What failed is shown above them. */
export function jobCounts(value: unknown, prefix = ""): [string, string][] {
  if (typeof value === "number") return value === 0 ? [] : [[prefix, value.toLocaleString("en-KE")]]
  if (Array.isArray(value)) return value.length > 0 && value.every((note) => typeof note === "string") ? [[prefix, value.join("; ")]] : []
  if (!value || typeof value !== "object") return []
  return Object.entries(value).flatMap(([key, inner]) =>
    key === "failedSteps" ? [] : jobCounts(inner, `${prefix} ${key.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()}`.trim()),
  )
}
