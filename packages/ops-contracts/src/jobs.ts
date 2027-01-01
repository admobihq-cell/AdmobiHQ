/** The API's scheduled jobs. `schedule` is UTC and must match apps/api/vercel.json (tested there). */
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

type Job = { label: string; does: string; path: string; schedule: string; when: string }

export const JOBS: Record<JobKey, Job> = {
  finance_daily: {
    label: "Nightly finance",
    does: "Checks unfinished payments, records ad spend and looks for refunds and disputes.",
    path: "/v1/cron/finance-daily",
    schedule: "30 21 * * *",
    when: "Every day at 00:30",
  },
  push_receipts: {
    label: "Push receipts",
    does: "Checks which phone notifications arrived.",
    path: "/v1/push-receipts/check",
    schedule: "0 3 * * *",
    when: "Every day at 06:00",
  },
  holiday_greetings: {
    label: "Holiday greetings",
    does: "Sends today's holiday greeting, and reminds ops to confirm dates that depend on the moon.",
    path: "/v1/cron/holiday-greetings",
    schedule: "0 5 * * *",
    when: "Every day at 08:00",
  },
  lifecycle_daily: {
    label: "Campaign messages",
    does: "Tells customers when a campaign starts, is about to end or has ended, and asks for feedback.",
    path: "/v1/cron/lifecycle-daily",
    schedule: "30 5 * * *",
    when: "Every day at 08:30",
  },
  booking_reminders: {
    label: "Booking reminders",
    does: "Reminds customers to pay or send artwork.",
    path: "/v1/cron/booking-reminders",
    schedule: "0 6 * * *",
    when: "Every day at 09:00",
  },
  reports_daily: {
    label: "Automatic reports",
    does: "Emails the monthly and end-of-campaign reports that are due.",
    path: "/v1/cron/reports-daily",
    schedule: "30 6 * * *",
    when: "Every day at 09:30",
  },
  privacy_retention: {
    label: "Privacy clean-up",
    does: "Removes old personal data the privacy policy says we don't keep.",
    path: "/v1/cron/privacy-retention",
    schedule: "0 1 * * 0",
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
  const due = lastDueAt(JOBS[key].schedule, now)
  return new Date(latest.started_at) < due && now.getTime() > due.getTime() + LATE_AFTER_MS ? "late" : "ok"
}

export const jobNeedsAttention = (status: JobStatus) => status === "failed" || status === "late"
