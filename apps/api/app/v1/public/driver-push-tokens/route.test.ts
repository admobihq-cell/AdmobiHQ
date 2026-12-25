import { beforeEach, describe, expect, it, vi } from "vitest"

const { upsert, getDriverAccess } = vi.hoisted(() => ({ upsert: vi.fn(), getDriverAccess: vi.fn() }))
vi.mock("@/lib/prisma", () => ({ prisma: { driverPushToken: { upsert } } }))
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: vi.fn(async () => null) }))
vi.mock("@/lib/driver/driver-auth", () => ({ getDriverAccess }))

import { POST } from "./route"

const register = async (body: object) => {
  const res = await POST(
    new Request("http://localhost/v1/public/driver-push-tokens", {
      method: "POST",
      body: JSON.stringify({ expoPushToken: "ExponentPushToken[x]", ...body }),
    }),
  )
  expect(res.status).toBe(200)
  return upsert.mock.calls[0]![0].update
}

describe("POST /v1/public/driver-push-tokens", () => {
  beforeEach(() => {
    upsert.mockReset()
    getDriverAccess.mockResolvedValue({ status: "unauthenticated" })
  })

  it("unlinks the phone once the app says it is signed out", async () => {
    expect(await register({ signedOut: true })).toMatchObject({ clerk_user_id: null })
  })

  it("keeps the link when a request merely arrives without its token", async () => {
    expect(await register({})).not.toHaveProperty("clerk_user_id")
  })

  it("links the phone to whoever is signed in", async () => {
    getDriverAccess.mockResolvedValue({ status: "authorized", userId: "user_1" })
    expect(await register({ signedOut: true })).toMatchObject({ clerk_user_id: "user_1" })
  })
})
