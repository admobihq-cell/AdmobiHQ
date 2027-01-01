import { createServer } from "node:http"
import type { AddressInfo } from "node:net"

import { afterEach, describe, expect, it, vi } from "vitest"

import "@/lib/load-env"

import { LIVE_SERVICE_KEYS } from "./test-live-keys"

afterEach(() => vi.unstubAllEnvs())

describe("tests can't reach a real service", () => {
  it("leaves every live key blank, even after load-env has read the .env files", () => {
    // Names only, so a failure never prints a key.
    expect(LIVE_SERVICE_KEYS.filter((name) => process.env[name])).toEqual([])
  })

  it("lets a test set a fake key of its own", () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_fake")
    expect(process.env.PAYSTACK_SECRET_KEY).toBe("sk_test_fake")
  })

  it("refuses a connection to another machine, by fetch or https", async () => {
    await expect(fetch("https://example.com")).rejects.toMatchObject({ cause: { message: expect.stringContaining("Tests may not connect to example.com") } })
    const { get } = await import("node:https")
    await expect(new Promise((_, reject) => get("https://example.com").on("error", reject))).rejects.toThrow("Tests may not connect to example.com")
  })

  it("still reaches this machine", async () => {
    const server = createServer((_req, res) => res.end("ok"))
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)
    expect(await res.text()).toBe("ok")
    server.close()
  })
})
