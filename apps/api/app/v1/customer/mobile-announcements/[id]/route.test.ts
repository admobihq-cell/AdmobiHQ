import { beforeEach, expect, it, vi } from "vitest"

vi.mock("@/lib/api-utils", async () => ({
  ...(await vi.importActual<typeof import("@/lib/api-utils")>("@/lib/api-utils")),
  requireCustomerAccess: vi.fn(async () => ({ access: { userId: "user_1" } })),
}))
const setRead = vi.fn(async (..._args: unknown[]) => true)
vi.mock("@/lib/push/announcement-inbox", () => ({ setAnnouncementDeliveryRead: (...args: unknown[]) => setRead(...args) }))

import { PATCH } from "./route"

const call = (id: string, body?: unknown) =>
  PATCH(new Request("http://localhost", { method: "PATCH", body: body === undefined ? undefined : JSON.stringify(body) }), { params: Promise.resolve({ id }) })

beforeEach(() => setRead.mockClear())

it("flips one of the caller's own phone announcements, and reads by default", async () => {
  expect((await call("7", { read: false })).status).toBe(200)
  expect(setRead).toHaveBeenLastCalledWith("customer-mobile", "user_1", 7, false)
  await call("7")
  expect(setRead).toHaveBeenLastCalledWith("customer-mobile", "user_1", 7, true)
})

it("is 400 for a bad id and 404 for one that isn't theirs", async () => {
  expect((await call("abc", {})).status).toBe(400)
  expect(setRead).not.toHaveBeenCalled()
  setRead.mockResolvedValueOnce(false)
  expect((await call("7", {})).status).toBe(404)
})
