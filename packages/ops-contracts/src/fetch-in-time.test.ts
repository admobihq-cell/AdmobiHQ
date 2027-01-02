import { afterEach, describe, expect, it, vi } from "vitest"

import { fetchInTime, fetchSignedIn } from "./fetch-in-time"

/** A connection that never answers, but does stop when told to. */
const dead = (_: string, init: RequestInit) =>
  new Promise<Response>((_, reject) => init.signal!.addEventListener("abort", () => reject(new Error("Aborted"))))

afterEach(() => vi.unstubAllGlobals())

describe("fetchInTime", () => {
  it("gives up on a dead connection, in words a person can use", async () => {
    vi.stubGlobal("fetch", dead)
    await expect(fetchInTime("http://x", {}, 10)).rejects.toThrow("couldn't reach Admobi")
  })

  it("stops when the caller does, without that message", async () => {
    vi.stubGlobal("fetch", dead)
    const caller = new AbortController()
    const asked = fetchInTime("http://x", { signal: caller.signal })
    caller.abort()
    await expect(asked).rejects.toThrow("Aborted")
  })

  it("hands back any answer, including a refusal", async () => {
    vi.stubGlobal("fetch", async () => new Response("no", { status: 500 }))
    expect((await fetchInTime("http://x")).status).toBe(500)
  })
})

describe("fetchSignedIn", () => {
  const passes: (string | null)[] = []
  const server = (...good: string[]) =>
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      const pass = new Headers(init.headers).get("Authorization")
      passes.push(pass)
      return new Response(null, { status: pass && good.includes(pass) ? 200 : 401 })
    })
  const person = async (options?: { skipCache?: boolean }) => (options?.skipCache ? "new" : "old")
  afterEach(() => void (passes.length = 0))

  it("sends once when the pass is good", async () => {
    server("Bearer old")
    expect((await fetchSignedIn(person, "http://x")).status).toBe(200)
    expect(passes).toEqual(["Bearer old"])
  })

  it("tries once more with a new pass, and only once", async () => {
    server("Bearer new")
    expect((await fetchSignedIn(person, "http://x")).status).toBe(200)
    server()
    expect((await fetchSignedIn(person, "http://x")).status).toBe(401)
    expect(passes).toEqual(["Bearer old", "Bearer new", "Bearer old", "Bearer new"])
  })

  it("doesn't try again for someone signed out", async () => {
    server()
    expect((await fetchSignedIn(async () => null, "http://x")).status).toBe(401)
    expect(passes).toEqual([null])
  })
})
