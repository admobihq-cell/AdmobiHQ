import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { checkServiceNow, readAnswer, retryWait, serviceState, watchedFetch, watchService } from "./service-status"

const json = (status: number) => new Response("{}", { status, headers: { "content-type": "application/json" } })
/** What Vercel really sent for api.admobihq.com on 2027-01-02. */
const suspended = () =>
  new Response("Payment required", { status: 402, headers: { "content-type": "text/plain; charset=utf-8", "x-vercel-error": "DEPLOYMENT_DISABLED" } })

const HEALTH = "http://api/v1/health"
let answer: (url: string) => Promise<Response>
let asked: string[]
let service: ReturnType<typeof watchService>
const onBack = vi.fn(async () => {})

beforeEach(() => {
  vi.useFakeTimers()
  asked = []
  onBack.mockReset().mockResolvedValue(undefined)
  vi.stubGlobal("fetch", (url: string) => {
    asked.push(url)
    return answer(url)
  })
  service = watchService({ healthUrl: HEALTH, onBack })
})
afterEach(() => {
  service.stop()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const settle = () => vi.advanceTimersByTimeAsync(0)
const checks = () => asked.filter((url) => url === HEALTH).length

describe("readAnswer", () => {
  it("tells the host refusing from the API refusing", () => {
    expect(readAnswer(suspended())).toBe("suspect")
    // A campaign submitted with too little in the wallet.
    expect(readAnswer(json(402))).toBe("up")
    expect(readAnswer(new Response("Internal Server Error", { status: 500 }))).toBe("suspect")
    expect(readAnswer(json(500))).toBe("suspect")
  })
  it("doesn't blame the API for Paystack, or learn anything from a 401", () => {
    expect(readAnswer(json(502))).toBeNull()
    expect(readAnswer(json(401))).toBeNull()
  })
})

describe("watchService", () => {
  it("stays up when one request fails and the check is fine, and loads it again", async () => {
    answer = async (url) => (url === HEALTH ? json(200) : json(500))
    await watchedFetch("http://api/v1/ops/a")
    await settle()
    expect(serviceState()).toBe("up")
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it("is down while the host refuses, checks ever less often, and comes back by itself", async () => {
    answer = async () => suspended()
    await watchedFetch("http://api/v1/ops/a")
    await settle()
    expect(serviceState()).toBe("down")
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(checks()).toBeGreaterThan(5)
    expect(checks()).toBeLessThan(13)
    expect(onBack).not.toHaveBeenCalled()
    answer = async () => json(200)
    await vi.advanceTimersByTimeAsync(140_000)
    expect(serviceState()).toBe("up")
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it("is offline when nothing answers, and a lost signal doesn't end an outage", async () => {
    answer = async () => Promise.reject(new TypeError("Network request failed"))
    await watchedFetch("http://api/v1/ops/a").catch(() => {})
    await settle()
    expect(serviceState()).toBe("offline")
    answer = async () => suspended()
    checkServiceNow()
    await settle()
    expect(serviceState()).toBe("down")
    answer = async () => Promise.reject(new TypeError("Network request failed"))
    checkServiceNow()
    await settle()
    expect(serviceState()).toBe("down")
  })

  it("is back the moment any request works, but not for a cached public answer", async () => {
    answer = async () => suspended()
    await watchedFetch("http://api/v1/ops/a")
    await settle()
    answer = async () => json(200)
    await watchedFetch("http://api/v1/public/config")
    expect(serviceState()).toBe("down")
    await watchedFetch("http://api/v1/ops/a")
    expect(serviceState()).toBe("up")
  })

  it("doesn't hammer a route that keeps failing while the API is fine", async () => {
    answer = async (url) => (url === HEALTH ? json(200) : json(500))
    onBack.mockImplementation(async () => void (await watchedFetch("http://api/v1/ops/broken")))
    await watchedFetch("http://api/v1/ops/broken")
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(serviceState()).toBe("up")
    expect(checks()).toBeLessThan(13)
  })

  it("ignores a request the screen dropped, and waits while the app is in the background", async () => {
    const caller = new AbortController()
    answer = async () => {
      caller.abort()
      throw new Error("Aborted")
    }
    await watchedFetch("http://api/v1/ops/search", { signal: caller.signal }).catch(() => {})
    await settle()
    expect(checks()).toBe(0)
    answer = async () => suspended()
    checkServiceNow()
    await settle()
    service.pause()
    const before = checks()
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(checks()).toBe(before)
    service.resume()
    await settle()
    expect(checks()).toBe(before + 1)
  })

  it("keeps the wait between 5 seconds and about 2 minutes", () => {
    expect(retryWait(0, 0.5)).toBe(5_000)
    expect(retryWait(99, 1)).toBe(138_000)
  })
})
