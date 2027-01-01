import { expect, it } from "vitest"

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

it("ends a download that stalls halfway with an error", async () => {
  const client = createOpsClient({ baseUrl: "http://x", getToken: async () => null, fetch: stalled as typeof fetch, requestTimeoutMs: 50 })
  await expect(client.documents.export({ entity: "leads", title: "T", headers: ["A"], rows: [["1"]] })).rejects.toMatchObject({ status: 408 })
}, 2_000)
