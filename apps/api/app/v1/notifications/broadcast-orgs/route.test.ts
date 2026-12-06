import { describe, expect, it, vi } from "vitest"

const broadcastToOrgs = vi.fn(async () => ({ id: 7, title: "t", target_count: 3 }))

vi.mock("@/lib/auth", () => ({
  requireOpsPermission: vi.fn(async () => ({ userId: "ops_1", email: "ops@admobihq.com" })),
}))
vi.mock("@/lib/audit", () => ({ auditFromOpsUser: vi.fn(async () => undefined) }))
vi.mock("@/lib/push/broadcast-orgs", () => ({
  broadcastToOrgs: (...a: unknown[]) => (broadcastToOrgs as (...x: unknown[]) => unknown)(...a),
}))

import { POST } from "./route"

const post = (body: unknown) =>
  POST(new Request("http://localhost/v1/notifications/broadcast-orgs", { method: "POST", body: JSON.stringify(body) }))

const valid = { org_ids: [1], member_scope: "owners_admins", channels: ["in_app"], title: "Hi", body: "There" }

describe("POST /v1/notifications/broadcast-orgs", () => {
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
