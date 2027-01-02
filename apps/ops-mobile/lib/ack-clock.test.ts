import { expect, it } from "vitest"

import { ackClock } from "./ack-clock"

const at = (seconds: number) => Date.parse("2026-12-10T09:00:00Z") + seconds * 1000
const waiting = { status: "new" as const, acknowledged_at: null, created_at: "2026-12-10T09:00:00Z" }

it("counts up, and is late only after the 5-minute target", () => {
  expect(ackClock(waiting, at(-4))).toEqual({ text: "Waiting 0m 0s", late: false })
  expect(ackClock(waiting, at(300))).toEqual({ text: "Waiting 5m 0s", late: false })
  expect(ackClock(waiting, at(301))).toEqual({ text: "Late: waiting 5m 1s", late: true })
  expect(ackClock(waiting, at(3 * 3600 + 65))).toEqual({ text: "Late: waiting 3h 1m", late: true })
})

it("stops once someone acknowledges it or it's over", () => {
  expect(ackClock({ ...waiting, acknowledged_at: "2026-12-10T09:01:00Z" }, at(400))).toBeNull()
  expect(ackClock({ ...waiting, status: "cancelled" }, at(400))).toBeNull()
})
