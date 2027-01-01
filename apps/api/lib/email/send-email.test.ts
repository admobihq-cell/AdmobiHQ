import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { sendEmail, sendEmailBatch } from "./send-email"

const post = vi.fn()
const reply = (status: number, body = "{}", headers: Record<string, string> = {}) => new Response(body, { status, headers })

beforeEach(() => {
  vi.stubGlobal("fetch", post)
  post.mockReset()
  vi.useFakeTimers()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it("passes the headers and the idempotency key", async () => {
  post.mockResolvedValue(reply(200))
  await sendEmail("a@x.co", "s", "h", { idempotencyKey: "k", headers: { "List-Unsubscribe": "<u>" } })
  const init = post.mock.calls[0]![1]
  expect(init.headers["Idempotency-Key"]).toBe("k")
  expect(JSON.parse(init.body).headers).toEqual({ "List-Unsubscribe": "<u>" })
})

it("waits and tries again once when Resend is busy, then reports the failure", async () => {
  post.mockResolvedValueOnce(reply(429, "slow", { "retry-after": "2" })).mockResolvedValueOnce(reply(200))
  const ok = sendEmail("a@x.co", "s", "h")
  await vi.advanceTimersByTimeAsync(2000)
  expect(await ok).toMatchObject({ success: true })
  post.mockImplementation(async () => reply(429, "slow"))
  const bad = expect(sendEmail("a@x.co", "s", "h")).rejects.toThrow("slow")
  await vi.advanceTimersByTimeAsync(10_000)
  await bad
  expect(post).toHaveBeenCalledTimes(4)
})

it("asks again after no answer only when a key makes that safe", async () => {
  post.mockRejectedValueOnce(new Error("timeout")).mockResolvedValueOnce(reply(200))
  expect(await sendEmail("a@x.co", "s", "h", { idempotencyKey: "k" })).toMatchObject({ success: true })
  expect(post.mock.calls[1]![1].body).toBe(post.mock.calls[0]![1].body)
  post.mockRejectedValueOnce(new Error("timeout"))
  await expect(sendEmail("a@x.co", "s", "h")).rejects.toThrow("timeout")
  expect(post).toHaveBeenCalledTimes(3)
})

it("counts a key Resend has already used as sent", async () => {
  post.mockResolvedValueOnce(reply(409, '{"name":"invalid_idempotent_request"}'))
  expect(await sendEmail("a@x.co", "s", "h", { idempotencyKey: "k" })).toMatchObject({ success: true })
})

it("waits and asks again while Resend is still working on the first try", async () => {
  const busy = () => reply(409, '{"name":"concurrent_idempotent_requests"}')
  post.mockRejectedValueOnce(new Error("timeout")).mockResolvedValueOnce(busy()).mockResolvedValueOnce(reply(200))
  const sent = expect(sendEmail("a@x.co", "s", "h", { idempotencyKey: "k" })).resolves.toMatchObject({ success: true })
  await vi.advanceTimersByTimeAsync(5000)
  await sent
  expect(post).toHaveBeenCalledTimes(3)
  post.mockImplementation(async () => busy())
  const stuck = expect(sendEmail("a@x.co", "s", "h", { idempotencyKey: "k" })).rejects.toThrow("concurrent")
  await vi.advanceTimersByTimeAsync(5000)
  await stuck
  expect(post).toHaveBeenCalledTimes(5)
})

it("keeps each person's own headers in a batch", async () => {
  post.mockResolvedValue(reply(200))
  await sendEmailBatch(
    [
      { to: "a@x.co", subject: "s", html: "h", headers: { "List-Unsubscribe": "<a>" } },
      { to: "b@x.co", subject: "s", html: "h" },
    ],
    { pauseMs: 0 },
  )
  const sent = JSON.parse(post.mock.calls[0]![1].body)
  expect(sent[0]).toMatchObject({ to: ["a@x.co"], headers: { "List-Unsubscribe": "<a>" } })
  expect(sent[1]).not.toHaveProperty("headers")
})
