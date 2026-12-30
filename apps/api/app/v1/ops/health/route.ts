import { NextResponse } from "next/server"

import { JOB_KEYS, jobStatus, type JobRunDto, type SystemHealthDto } from "@workspace/ops-contracts"

import { requireOpsAdminAccess } from "@/lib/api-utils"
import { prisma } from "@/lib/prisma"
import { liveRedis } from "@/lib/realtime"

const RUNS_SHOWN = 14

/** Scheduled jobs with their latest runs, and which services are set up. */
export async function GET() {
  const auth = await requireOpsAdminAccess()
  if (auth.error) return auth.error

  const jobs = await Promise.all(
    JOB_KEYS.map(async (key) => {
      const rows = await prisma.jobRun.findMany({ where: { job: key }, orderBy: { started_at: "desc" }, take: RUNS_SHOWN })
      const runs = rows.map(
        (r): JobRunDto => ({
          id: r.id,
          trigger: r.trigger === "manual" ? "manual" : "schedule",
          started_at: r.started_at.toISOString(),
          finished_at: r.finished_at?.toISOString() ?? null,
          status: r.status as JobRunDto["status"],
          error: r.error,
          summary: r.summary,
        }),
      )
      return { key, status: jobStatus(key, runs), runs }
    }),
  )

  return NextResponse.json({
    jobs,
    services: { email: Boolean(process.env.resend_api_key?.trim()), live: liveRedis() !== null },
    privacyDeletes: process.env.PRIVACY_RETENTION_ENFORCE === "true",
  } satisfies SystemHealthDto)
}
