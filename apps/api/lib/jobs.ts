import { NextResponse } from "next/server"
import type { Prisma } from "@prisma/client"

import { JOB_STUCK_MS, JOBS, type JobKey } from "@workspace/ops-contracts"

import { jsonError, requireOpsAdminAccess, timingSafeEqual } from "@/lib/api-utils"
import { auditFromOpsUser } from "@/lib/audit"
import { renderTemplate } from "@/lib/email/render-template"
import { sendAdminEmail } from "@/lib/email/send-email"
import { MoneyUpdate } from "@/lib/email/templates/MoneyUpdate"
import { prisma } from "@/lib/prisma"

/** Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. */
function hasCronSecret(req: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret) return false
  return timingSafeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`)
}

/** Recording never stops a job: a failure to write is logged, and the job runs on. */
async function quietly<T>(work: Promise<T>): Promise<T | null> {
  try {
    return await work
  } catch (error) {
    console.error("[jobs] couldn't record the run:", error)
    return null
  }
}

/**
 * Guards, runs and records one scheduled job. Only the scheduler or an admin may start it. A job that
 * finishes with `failedSteps` counts as failed, though the rest of its work is done.
 */
export async function jobRoute(job: JobKey, req: Request, run: () => Promise<object>): Promise<NextResponse> {
  const trigger = hasCronSecret(req) ? "schedule" : "manual"
  if (trigger === "manual") {
    const auth = await requireOpsAdminAccess()
    if (auth.error) return auth.error
    const running = await quietly(
      prisma.jobRun.findFirst({ where: { job, status: "running", started_at: { gt: new Date(Date.now() - JOB_STUCK_MS) } }, select: { id: true } }),
    )
    if (running) return jsonError(`${JOBS[job].label} is already running.`, 409)
    await auditFromOpsUser(auth.access, {
      action: "update",
      entity_type: "scheduled_job",
      entity_id: job,
      summary: `Started ${JOBS[job].label.toLowerCase()} by hand`,
    })
  }

  const row = await quietly(prisma.jobRun.create({ data: { job, trigger }, select: { id: true } }))
  const finish = async (status: "ok" | "failed", data: { error?: string; summary?: object }) => {
    if (row) {
      await quietly(
        prisma.jobRun.update({
          where: { id: row.id },
          data: { status, finished_at: new Date(), error: data.error?.slice(0, 500), summary: data.summary as Prisma.InputJsonObject | undefined },
        }),
      )
    }
    if (status === "failed") await tellTeam(job, data.error ?? "No reason given")
  }

  try {
    const summary = await run()
    const failedSteps = (summary as { failedSteps?: string[] }).failedSteps ?? []
    await finish(failedSteps.length > 0 ? "failed" : "ok", {
      summary,
      error: failedSteps.length > 0 ? `These steps failed: ${failedSteps.join(", ")}. The rest finished.` : undefined,
    })
    return NextResponse.json(summary)
  } catch (error) {
    console.error(`[jobs] ${job}`, error)
    await finish("failed", { error: error instanceof Error ? error.message : String(error) })
    return jsonError(`${JOBS[job].label} failed`, 500)
  }
}

async function tellTeam(job: JobKey, error: string) {
  try {
    const title = `${JOBS[job].label} failed`
    await sendAdminEmail(title, await renderTemplate(MoneyUpdate, { title, body: `${error.slice(0, 500)} Open Settings → Health in the console to run it again.` }), "system")
  } catch (e) {
    console.error("[jobs] couldn't email the team:", e)
  }
}
