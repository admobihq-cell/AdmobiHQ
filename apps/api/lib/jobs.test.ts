import { readFileSync } from "node:fs"
import path from "node:path"

import { JOB_KEYS, JOBS } from "@workspace/ops-contracts"
import { beforeEach, expect, it, vi } from "vitest"

const jobRun = { create: vi.fn(), update: vi.fn(), findFirst: vi.fn() }
vi.mock("@/lib/prisma", () => ({
  prisma: {
    jobRun: {
      create: (a: unknown) => jobRun.create(a),
      update: (a: unknown) => jobRun.update(a),
      findFirst: (a: unknown) => jobRun.findFirst(a),
    },
  },
}))
let admin = false
vi.mock("@/lib/api-utils", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api-utils")>("@/lib/api-utils")
  return {
    ...actual,
    requireOpsAdminAccess: vi.fn(async () => (admin ? { access: { email: "a@admobihq.com" } } : { error: actual.jsonError("Forbidden", 403) })),
  }
})
vi.mock("@/lib/audit", () => ({ auditFromOpsUser: vi.fn() }))
const sendAdminEmail = vi.fn()
vi.mock("@/lib/email/send-email", () => ({ sendAdminEmail: (...a: unknown[]) => sendAdminEmail(...a) }))

import { jobRoute } from "./jobs"

const request = (secret?: string) =>
  new Request("http://localhost", { method: "POST", headers: secret ? { authorization: `Bearer ${secret}` } : {} })
const run = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, "error").mockImplementation(() => {})
  vi.stubEnv("CRON_SECRET", "s3cret")
  admin = false
  run.mockResolvedValue({ done: 1 })
  jobRun.create.mockResolvedValue({ id: 7 })
  jobRun.update.mockResolvedValue({})
  jobRun.findFirst.mockResolvedValue(null)
})

it("matches the schedules Vercel runs", () => {
  const { crons } = JSON.parse(readFileSync(path.resolve(__dirname, "../vercel.json"), "utf8")) as { crons: { path: string; schedule: string }[] }
  const ours = JOB_KEYS.flatMap((key) => JOBS[key].schedules.map((schedule) => ({ path: JOBS[key].path, schedule })))
  const text = (jobs: { path: string; schedule: string }[]) => jobs.map((job) => `${job.path} ${job.schedule}`).sort()
  expect(text(ours)).toEqual(text(crons))
  // Vercel's Hobby plan refuses a deployment with a job that runs more than once a day.
  for (const { schedule } of crons) expect(schedule).toMatch(/^\d+ \d+ \* \* (\*|\d)$/)
})

it("runs for the scheduler or an admin, and nobody else", async () => {
  expect((await jobRoute("finance_daily", request(), run)).status).toBe(403)
  expect((await jobRoute("finance_daily", request("wrong"), run)).status).toBe(403)
  expect(run).not.toHaveBeenCalled()
  expect((await jobRoute("finance_daily", request("s3cret"), run)).status).toBe(200)
  expect(jobRun.create).toHaveBeenLastCalledWith(expect.objectContaining({ data: { job: "finance_daily", trigger: "schedule" } }))
  admin = true
  expect((await jobRoute("finance_daily", request(), run)).status).toBe(200)
  expect(jobRun.create).toHaveBeenLastCalledWith(expect.objectContaining({ data: { job: "finance_daily", trigger: "manual" } }))
})

it("won't start by hand while it is already running", async () => {
  admin = true
  jobRun.findFirst.mockResolvedValue({ id: 6 })
  expect((await jobRoute("finance_daily", request(), run)).status).toBe(409)
  expect(run).not.toHaveBeenCalled()
})

it("records a failure, or a step that failed, and emails the team", async () => {
  run.mockRejectedValueOnce(new Error("Paystack is down"))
  expect((await jobRoute("finance_daily", request("s3cret"), run)).status).toBe(500)
  expect(jobRun.update.mock.calls[0]![0]).toMatchObject({ where: { id: 7 }, data: { status: "failed", error: "Paystack is down" } })
  run.mockResolvedValueOnce({ failedSteps: ["refunds"] })
  expect((await jobRoute("finance_daily", request("s3cret"), run)).status).toBe(200)
  expect(jobRun.update.mock.calls[1]![0]).toMatchObject({ data: { status: "failed", error: expect.stringContaining("refunds") } })
  expect(sendAdminEmail).toHaveBeenCalledTimes(2)
})

it("still runs the job when it can't be recorded", async () => {
  jobRun.create.mockRejectedValue(new Error("no table"))
  expect((await jobRoute("finance_daily", request("s3cret"), run)).status).toBe(200)
  expect(run).toHaveBeenCalledTimes(1)
})
