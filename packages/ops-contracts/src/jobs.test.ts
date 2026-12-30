import { expect, it } from "vitest"

import { jobStatus, lastDueAt, type JobRunDto } from "./jobs"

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
