import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"

const broadcastToOrgs = vi.fn(async () => ({ id: 7, title: "t", target_count: 3 }))

vi.mock("@/lib/auth", () => ({
  requireOpsPermission: vi.fn(async () => ({ userId: "ops_1", email: "ops@admobihq.com" })),
}))
const audit = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock("@/lib/audit", () => ({ auditFromOpsUser: audit }))
vi.mock("@/lib/push/broadcast-orgs", () => ({
  broadcastToOrgs: (...a: unknown[]) => (broadcastToOrgs as (...x: unknown[]) => unknown)(...a),
}))

import { POST } from "./route"

const post = (body: unknown) =>
  POST(new Request("http://localhost/v1/notifications/broadcast-orgs", { method: "POST", body: JSON.stringify(body) }))

const valid = { org_ids: [1], member_scope: "owners_admins", channels: ["in_app"], title: "Hi", body: "There" }

const withEmail = { ...valid, channels: ["in_app", "email"], email_subject: "Hi", email_body: "There" }

describe("POST /v1/notifications/broadcast-orgs", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv("UNSUBSCRIBE_SECRET", "test-secret")
  })
  afterAll(() => vi.unstubAllEnvs())

  it("refuses email while unsubscribe links can't be made, before sending or saving anything", async () => {
    vi.stubEnv("UNSUBSCRIBE_SECRET", "")
    for (const channels of [["email"], ["in_app", "email"]]) {
      const res = await post({ ...withEmail, channels })
      expect(res.status).toBe(409)
      expect((await res.json()).error).toBe(
        "Email can't be sent yet because unsubscribe links aren't set up. Untick Email, or ask an admin to set UNSUBSCRIBE_SECRET.",
      )
    }
    // broadcastToOrgs is what saves the announcement and sends on every channel.
    expect(broadcastToOrgs).not.toHaveBeenCalled()
    expect(audit).not.toHaveBeenCalled()

    expect((await post(valid)).status).toBe(201)
    expect(broadcastToOrgs).toHaveBeenCalledTimes(1)
  })

  it("sends email once they can", async () => {
    expect((await post(withEmail)).status).toBe(201)
  })

  it("rejects an unknown placeholder before sending anything", async () => {
    const res = await post({ ...valid, title: "Hi {{name}}" })
    expect(res.status).toBe(400)
    expect(broadcastToOrgs).not.toHaveBeenCalled()
  })

  it("sends a valid request and returns the broadcast", async () => {
    const res = await post(valid)
    expect(res.status).toBe(201)
    expect((await res.json()).id).toBe(7)
    expect(broadcastToOrgs).toHaveBeenCalledTimes(1)
  })
})
