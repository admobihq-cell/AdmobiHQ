import { expect, it, vi } from "vitest"

const preview = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => ({ people: 1, organizations: 1 })))
vi.mock("@/lib/push/broadcast-orgs", () => ({ previewOrgBroadcast: preview }))
vi.mock("@/lib/api-utils", async () => ({ ...(await vi.importActual<object>("@/lib/api-utils")), requireOpsPermissionAccess: vi.fn(async () => ({ access: {} })) }))

import { POST } from "./route"

const ask = (body: object) => POST(new Request("http://localhost", { method: "POST", body: JSON.stringify({ org_ids: [1], member_scope: "everyone", ...body }) }))

it("counts people for the channels asked about, and for every channel when an older app names none", async () => {
  await ask({ channels: ["email"] })
  expect(preview).toHaveBeenLastCalledWith([1], "everyone", ["email"])
  await ask({})
  expect(preview).toHaveBeenLastCalledWith([1], "everyone", undefined)
  expect((await ask({ channels: ["fax"] })).status).toBe(400)
})
