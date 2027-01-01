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

const pictureForMessage = vi.hoisted(() => vi.fn())
vi.mock("@/lib/ops-media/pictures", async () => ({ ...(await vi.importActual<object>("@/lib/ops-media/pictures")), pictureForMessage }))

import { POST } from "./route"

const post = (secret: string, body: unknown) =>
  POST(
    new Request("http://localhost/v1/notifications/broadcast", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
      body: JSON.stringify(body),
    }),
  )

const PICTURE = "https://store.public.blob.vercel-storage.com/ops-pictures/flag.png"

describe("a picture on an announcement", () => {
  const send = (image_url?: string) =>
    POST(new Request("http://localhost/v1/notifications/broadcast", { method: "POST", body: JSON.stringify({ title: "Hi", body: "There", category: "promo", target_apps: ["driver-web"], image_url }) }))
  beforeEach(() => {
    broadcastAnnouncement.mockClear()
    requireOpsPermission.mockResolvedValueOnce({ userId: "ops_1", email: "ops@admobihq.com" } as never)
  })

  it("goes with the description saved in the library", async () => {
    pictureForMessage.mockResolvedValue({ image_url: PICTURE, image_alt: "The Kenyan flag" })
    expect((await send(PICTURE)).status).toBe(201)
    expect((broadcastAnnouncement.mock.calls as unknown[][])[0]![0]).toMatchObject({ image_url: PICTURE, image_alt: "The Kenyan flag" })
  })

  it("is refused, and nothing is sent, when it isn't ours", async () => {
    pictureForMessage.mockResolvedValue(null)
    const res = await send("https://example.com/x.png")
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe("Choose a picture from the library.")
    expect(broadcastAnnouncement).not.toHaveBeenCalled()
  })
})

const notice = { title: "New update", body: "Update now", category: "system", target_apps: ["customer-mobile"] }

describe("POST /v1/notifications/broadcast with a secret (#200)", () => {
  beforeEach(() => {
    broadcastAnnouncement.mockClear()
    pictureForMessage.mockResolvedValue({ image_url: null, image_alt: null })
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
