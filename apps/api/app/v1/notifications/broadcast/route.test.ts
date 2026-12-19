import { beforeEach, describe, expect, it, vi } from "vitest"

const broadcastAnnouncement = vi.fn(async () => ({ id: 9, title: "t", target_count: 2 }))
const requireOpsPermission = vi.fn(async () => {
  throw new Response("Unauthorized", { status: 401 })
})

vi.mock("@/lib/auth", () => ({ requireOpsPermission: () => requireOpsPermission() }))
vi.mock("@/lib/audit", () => ({ auditFromOpsUser: vi.fn(), recordAuditEvent: vi.fn() }))
vi.mock("@/lib/push/broadcast-announcement", () => ({
  broadcastAnnouncement: (...a: unknown[]) => (broadcastAnnouncement as (...x: unknown[]) => unknown)(...a),
}))

import { POST } from "./route"

const post = (secret: string, body: unknown) =>
  POST(
    new Request("http://localhost/v1/notifications/broadcast", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
      body: JSON.stringify(body),
    }),
  )

const notice = { title: "New update", body: "Update now", category: "system", target_apps: ["customer-mobile"] }

describe("POST /v1/notifications/broadcast with a secret (#200)", () => {
  beforeEach(() => {
    broadcastAnnouncement.mockClear()
    process.env.RELEASE_BROADCAST_SECRET = "release-secret"
    process.env.CRON_SECRET = "cron-secret"
  })

  it("sends the release notice with the release secret", async () => {
    expect((await post("release-secret", notice)).status).toBe(201)
    expect(broadcastAnnouncement).toHaveBeenCalledTimes(1)
  })

  it("no longer accepts CRON_SECRET", async () => {
    expect((await post("cron-secret", notice)).status).toBe(401)
    expect(broadcastAnnouncement).not.toHaveBeenCalled()
  })

  it("refuses other apps, categories or images on the release secret", async () => {
    for (const body of [
      { ...notice, target_apps: ["driver-mobile"] },
      { ...notice, target_apps: ["customer-mobile", "driver-mobile"] },
      { ...notice, category: "promo" },
      { ...notice, image_url: "https://example.com/x.png" },
    ]) {
      expect((await post("release-secret", body)).status).toBe(403)
    }
    expect(broadcastAnnouncement).not.toHaveBeenCalled()
  })
})
