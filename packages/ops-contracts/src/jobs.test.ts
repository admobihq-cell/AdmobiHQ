import { expect, it } from "vitest"

import { jobCounts, jobRunsAgainToday, jobsSummary, jobStatus, lastDueAt, type JobRunDto } from "./jobs"

const run = (started_at: string, status: JobRunDto["status"] = "ok"): JobRunDto => ({
  id: 1, trigger: "schedule", started_at, finished_at: null, status, error: null, summary: null,
})
const at = (iso: string) => new Date(iso)

it("finds the last due time, daily and weekly", () => {
  expect(lastDueAt("30 21 * * *", at("2026-12-30T21:29:00Z")).toISOString()).toBe("2026-12-29T21:30:00.000Z")
  expect(lastDueAt("30 21 * * *", at("2026-12-30T21:30:00Z")).toISOString()).toBe("2026-12-30T21:30:00.000Z")
  // 27 December 2026 is a Sunday.
  expect(lastDueAt("0 1 * * 0", at("2026-12-30T12:00:00Z")).toISOString()).toBe("2026-12-27T01:00:00.000Z")
  expect(lastDueAt("0 1 * * 0", at("2026-12-27T00:59:00Z")).toISOString()).toBe("2026-12-20T01:00:00.000Z")
})

it("is late only two hours after the due time, and OK again after any run", () => {
  const yesterday = [run("2026-12-29T06:00:10Z")]
  expect(jobStatus("booking_reminders", yesterday, at("2026-12-30T07:59:00Z"))).toBe("ok")
  expect(jobStatus("booking_reminders", yesterday, at("2026-12-30T08:01:00Z"))).toBe("late")
  expect(jobStatus("booking_reminders", [run("2026-12-30T08:30:00Z"), ...yesterday], at("2026-12-30T09:00:00Z"))).toBe("ok")
})

it("says failed for a failure or a run that was cut off, and none before the first run", () => {
  const now = at("2026-12-30T06:20:00Z")
  expect(jobStatus("booking_reminders", [run("2026-12-30T06:00:00Z", "failed")], now)).toBe("failed")
  expect(jobStatus("booking_reminders", [run("2026-12-30T06:00:00Z", "running")], now)).toBe("failed")
  expect(jobStatus("booking_reminders", [run("2026-12-30T06:15:00Z", "running")], now)).toBe("running")
  expect(jobStatus("booking_reminders", [], now)).toBe("none")
})

it("is late for any of its times of day, until a later run makes up for it", () => {
  const all = ["05", "08", "11", "14"].map((hour) => run(`2026-12-29T${hour}:00:10Z`)).reverse()
  const on = (time: string) => at(`2026-12-30T${time}:00Z`)
  expect(jobStatus("holiday_greetings", all, on("06:59"))).toBe("ok")
  expect(jobStatus("holiday_greetings", all, on("07:01"))).toBe("late")
  // The next one being due doesn't hide the one that was missed.
  expect(jobStatus("holiday_greetings", all, on("08:30"))).toBe("late")
  expect(jobStatus("holiday_greetings", [run("2026-12-30T08:10:00Z"), ...all], on("08:30"))).toBe("ok")
  expect(jobStatus("holiday_greetings", [run("2026-12-30T08:10:00Z"), ...all], on("13:01"))).toBe("late")
})

it("knows whether another run comes today", () => {
  expect(jobRunsAgainToday("holiday_greetings", at("2026-12-30T05:40:00Z"))).toBe(true)
  expect(jobRunsAgainToday("holiday_greetings", at("2026-12-30T13:59:00Z"))).toBe(true)
  // Vercel's Hobby plan starts a job any time within its hour.
  expect(jobRunsAgainToday("holiday_greetings", at("2026-12-30T14:00:00Z"))).toBe(false)
  // 01:00 in Nairobi on the 31st, with that day's runs ahead.
  expect(jobRunsAgainToday("holiday_greetings", at("2026-12-30T22:00:00Z"))).toBe(true)
})

it("sums up the jobs, naming the ones that need attention", () => {
  expect(jobsSummary([{ key: "finance_daily", status: "ok", runs: [] }])).toBe("Every scheduled job is running on time.")
  expect(jobsSummary([{ key: "finance_daily", status: "none", runs: [] }])).toBe("Nothing has failed. Some jobs haven't run yet.")
  expect(
    jobsSummary([
      { key: "finance_daily", status: "failed", runs: [] },
      { key: "push_receipts", status: "late", runs: [] },
      { key: "reports_daily", status: "ok", runs: [] },
    ]),
  ).toBe("2 jobs need attention: Nightly finance failed, Push receipts is late")
})

it("reads a job's counts, leaving out zeros and the failed steps", () => {
  expect(jobCounts({ payments: { settledCount: 3, failed: 0 }, missed_days: ["Eid", "Diwali"], failedSteps: ["refunds"], note: null })).toEqual([
    ["payments settled count", "3"],
    ["missed days", "Eid; Diwali"],
  ])
  expect(jobCounts(null)).toEqual([])
})
