import { beforeEach, expect, it, vi } from "vitest"

const upsert = vi.fn()
const findUnique = vi.fn()
let access = { role: "member", permissions: ["flags"], email: "ops@admobihq.com", userId: "user_ops" }

vi.mock("@/lib/prisma", () => ({
  prisma: { platformFlag: { upsert: (a: unknown) => upsert(a), findUnique: (a: unknown) => findUnique(a), findMany: vi.fn(async () => []) } },
}))
vi.mock("@/lib/api-utils", async () => ({
  ...(await vi.importActual<typeof import("@/lib/api-utils")>("@/lib/api-utils")),
  requireOpsPermissionAccess: vi.fn(async () => ({ access })),
}))
vi.mock("@/lib/audit", () => ({ auditFromOpsUser: vi.fn() }))
vi.mock("@/lib/realtime", () => ({ liveChannel: { ops: "ops" }, publishLive: vi.fn() }))
const alertOpsFinance = vi.fn()
vi.mock("@/lib/payments/money-notify", () => ({ alertOpsFinance: (a: unknown) => alertOpsFinance(a) }))
const sendAdminEmail = vi.fn()
vi.mock("@/lib/email/send-email", () => ({ sendAdminEmail: (...a: unknown[]) => sendAdminEmail(...a) }))

import { assertNotPaused, pausedResponse } from "@/lib/pauses"

import { PATCH } from "./route"

const patch = (body: unknown) => PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify(body) }))

beforeEach(() => {
  vi.clearAllMocks()
  access = { ...access, role: "member", permissions: ["flags"] }
  upsert.mockImplementation(async ({ create }: { create: object }) => ({ ...create, updated_at: new Date() }))
})

it("pauses with a reason, a message and a reminder, and tells finance about money", async () => {
  const res = await patch({ key: "payouts", paused: true, reason: "Wrong amount", message: "Back soon", remindInHours: 4 })
  expect(res.status).toBe(200)
  expect(await res.json()).toMatchObject({ key: "payouts", paused: true, reason: "Wrong amount", message: "Back soon" })
  expect(upsert.mock.calls[0]![0]).toMatchObject({ where: { key: "pause_payouts" }, create: { enabled: true, remind_at: expect.any(Date) } })
  expect(alertOpsFinance).toHaveBeenCalledWith(expect.objectContaining({ title: "Driver payouts paused", email: true }))
})

it("refuses to pause without a reason", async () => {
  expect((await patch({ key: "payments", paused: true, reason: "", message: "Back soon" })).status).toBe(400)
  expect(upsert).not.toHaveBeenCalled()
})

it("won't start money again for someone without that money's permission", async () => {
  expect((await patch({ key: "payouts", paused: false })).status).toBe(403)
  expect(upsert).not.toHaveBeenCalled()
  access = { ...access, permissions: ["flags", "payouts"] }
  expect((await patch({ key: "payouts", paused: false })).status).toBe(200)
  access = { ...access, permissions: ["flags"] }
  expect((await patch({ key: "bookings", paused: false })).status).toBe(200)
})

it("reads the database on every check and answers 409 with ops's message", async () => {
  findUnique.mockResolvedValue({ enabled: true, message: "Back soon" })
  await expect(assertNotPaused("payments")).rejects.toThrow("Back soon")
  const res = await pausedResponse("bookings")
  expect(res?.status).toBe(409)
  expect(await res?.json()).toMatchObject({ error: "Back soon" })
  findUnique.mockResolvedValue({ enabled: false, message: null })
  await expect(assertNotPaused("payments")).resolves.toBeUndefined()
  expect(await pausedResponse("bookings", "payments")).toBeNull()
  expect(findUnique).toHaveBeenCalledTimes(5)
})
