import { beforeEach, expect, it, vi } from "vitest"

const upsert = vi.fn()
const stored = vi.fn()
vi.mock("@/lib/prisma", () => ({ prisma: { companySettings: { findUnique: () => stored(), upsert: (a: unknown) => upsert(a) } } }))
vi.mock("@/lib/api-utils", async () => ({
  ...(await vi.importActual<typeof import("@/lib/api-utils")>("@/lib/api-utils")),
  requireOpsAdminAccess: vi.fn(async () => ({ access: { email: "admin@admobihq.com" } })),
}))
const audit = vi.fn()
vi.mock("@/lib/audit", () => ({ auditFromOpsUser: (...a: unknown[]) => audit(...a) }))
vi.mock("@/lib/ops-staff", () => ({ opsAdminEmails: async () => ["second@admobihq.com"] }))
const sendEmail = vi.fn()
vi.mock("@/lib/email/send-email", () => ({ sendEmail: (...a: unknown[]) => sendEmail(...a) }))
vi.mock("@/lib/email/render-template", () => ({ renderTemplate: async (_: unknown, props: { body: string }) => props.body }))

import { PATCH } from "./route"

const patch = (body: unknown) => PATCH(new Request("http://localhost", { method: "PATCH", body: JSON.stringify(body) }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv("ADMIN_EMAIL", "inbox@admobihq.com")
  stored.mockResolvedValue({ details: { accountNumber: "1111222233" }, updated_by_email: null, updated_at: new Date() })
})

it("saves ordinary details without an email, keeping the rest", async () => {
  expect((await patch({ details: { taxPin: "p051234567z" } })).status).toBe(200)
  expect(upsert.mock.calls[0]![0]).toMatchObject({ update: { details: { taxPin: "P051234567Z", accountNumber: "1111222233", name: "Admobi Media" } } })
  expect(sendEmail).not.toHaveBeenCalled()
})

it("won't change where money goes until it is confirmed", async () => {
  const res = await patch({ details: { accountNumber: "9999888877" } })
  expect(res.status).toBe(409)
  expect((await res.json()).issues).toEqual({ payment: ["accountNumber"] })
  expect(upsert).not.toHaveBeenCalled()
})

it("emails the shared inbox and every admin, with only the last four digits", async () => {
  expect((await patch({ details: { accountNumber: "9999888877" }, confirmPayment: true })).status).toBe(200)
  await vi.waitFor(() => expect(sendEmail).toHaveBeenCalled())
  const [to, , body] = sendEmail.mock.calls[0]!
  expect(to).toEqual(["inbox@admobihq.com", "second@admobihq.com"])
  expect(body).toContain("…2233 → …8877")
  expect(JSON.stringify([body, audit.mock.calls])).not.toMatch(/9999888877|1111222233/)
})
