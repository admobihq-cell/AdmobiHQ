import { afterEach, expect, it, vi } from "vitest"

import { createOpsClient } from "./index"
import { sendToStorage } from "./send-to-storage"

const MB = 1024 * 1024
const ticket = { uploadUrl: "https://storage.test/upload", fields: { signature: "sig" }, uploadId: "u1", resourceType: "image" } as Parameters<typeof sendToStorage>[0]
const file = (size: number) => Object.defineProperty(new File(["x"], "ad.png", { type: "image/png" }), "size", { value: size })
/** Never answers, until it is cancelled. */
const stalled = (_url: unknown, init?: RequestInit) =>
  new Promise<Response>((_, reject) => init!.signal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it("lets go of a stalled upload, and gives a big file the time it needs", async () => {
  vi.useFakeTimers()
  vi.stubGlobal("fetch", vi.fn(stalled))
  const small = vi.fn()
  const big = vi.fn()
  const both = Promise.all([sendToStorage(ticket, file(MB)).catch(small), sendToStorage(ticket, file(50 * MB)).catch(big)])
  // 1 MB at 8 KB a second takes just over two minutes.
  await vi.advanceTimersByTimeAsync(129_000)
  expect(small).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(small).toHaveBeenCalledWith(expect.objectContaining({ message: "The upload took too long, so the file wasn't saved. Check your connection and try again." }))
  // And 50 MB an hour and 47 minutes.
  await vi.advanceTimersByTimeAsync(104 * 60_000)
  expect(big).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(3 * 60_000)
  expect(big).toHaveBeenCalled()
  await both
})

it("leaves no timer after an answer or a refusal", async () => {
  vi.useFakeTimers()
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({})))
  await expect(sendToStorage(ticket, file(MB))).resolves.toEqual({ uploadId: "u1", resourceType: "image", filename: "ad.png" })
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: { message: "Bad type" } }, { status: 400 })))
  await expect(sendToStorage(ticket, file(MB))).rejects.toThrow("Upload failed: Bad type")
  expect(vi.getTimerCount()).toBe(0)
})

it("says an ops file may be saved only when its last answer got lost", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({})))
  const client = (answer: () => Response) =>
    createOpsClient({ baseUrl: "http://x", getToken: async () => null, fetch: (async (url: string) => (url.endsWith("/uploads") ? Response.json(ticket) : answer())) as unknown as typeof fetch })
  const lost = client(() => {
    throw new TypeError("Failed to fetch")
  })
  await expect(lost.media.upload(file(1), null)).rejects.toThrow("look for the file in the Media Manager before you try again")
  await expect(client(() => Response.json({}, { status: 502 })).media.upload(file(1), null)).rejects.toThrow("look for the file")
  await expect(client(() => Response.json({ error: "That file is too big" }, { status: 400 })).media.upload(file(1), null)).rejects.toThrow("That file is too big")
})
