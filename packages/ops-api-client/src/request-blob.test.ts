import { afterEach, expect, it, vi } from "vitest"

import { createOpsClient } from "./index"

/** Sends the headers and a first piece, then nothing more until it is cancelled. */
const stalled = async (_url: unknown, init?: RequestInit) =>
  new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([1]))
        init!.signal!.addEventListener("abort", () => controller.error(new DOMException("Aborted", "AbortError")))
      },
    }),
  )

afterEach(() => void vi.useRealTimers())

it("gives a file the long limit, and ends a download that stalls halfway with an error", async () => {
  vi.useFakeTimers()
  const client = createOpsClient({ baseUrl: "http://x", getToken: async () => null, fetch: stalled as typeof fetch })
  const ended = vi.fn()
  const file = client.documents.export({ entity: "leads", title: "T", headers: ["A"], rows: [["1"]] }).catch(ended)
  await vi.advanceTimersByTimeAsync(300_000)
  expect(ended).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(10_000)
  await file
  expect(ended).toHaveBeenCalledWith(expect.objectContaining({ status: 408 }))
})
