import { describe, expect, it, vi } from "vitest"

// No supportIdentity model on purpose: touching it would throw.
const findMany = vi.fn(async () => [])
vi.mock("@/lib/prisma", () => ({
  prisma: {
    supportCase: {
      create: vi.fn(async ({ data }) => ({ ...data, id: 7, status: "open", priority: "normal", created_at: new Date(), updated_at: new Date() })),
      findMany,
    },
  },
}))
vi.mock("@/lib/customer/customer-auth", () => ({ getCustomerAccess: vi.fn(async () => ({ status: "unauthenticated" })) }))
vi.mock("@/lib/driver/driver-auth", () => ({ getDriverAccess: vi.fn(async () => ({ status: "unauthenticated" })), requireDriverUser: vi.fn() }))
vi.mock("@/lib/auth", () => ({ requireOpsAdmin: vi.fn(), requireOpsPermission: vi.fn(), requireOpsUser: vi.fn() }))
vi.mock("@/lib/audit", () => ({ auditPublic: vi.fn() }))
vi.mock("@/lib/email/send-email", () => ({ sendEmail: vi.fn(async () => undefined), sendAdminEmail: vi.fn(async () => undefined) }))
vi.mock("@/lib/email/render-template", () => ({ renderTemplate: vi.fn(async () => "<p></p>") }))
vi.mock("@/lib/push/ops-alerts", () => ({ notifyOpsStaffAlert: vi.fn() }))
vi.mock("@/lib/realtime", () => ({ liveChannel: { ops: "ops" }, publishLive: vi.fn() }))
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: vi.fn(async () => null), underRecipientEmailCap: vi.fn(async () => true) }))
vi.mock("@/lib/turnstile", () => ({ verifyTurnstile: vi.fn(async () => true) }))

const { GET, POST } = await import("./route")

const create = (email: string) =>
  POST(
    new Request("http://localhost/v1/public/support", {
      method: "POST",
      body: JSON.stringify({ contact_name: "A", contact_email: email, channel: "driver-web", subject: "s", message: "m" }),
    }),
  )

describe("support identity token is retired (#169)", () => {
  it("never hands out an identity token, even to the first caller for an email", async () => {
    for (const email of ["jane@example.com", "Jane@Example.com"]) {
      const res = await create(email)
      expect(res.status).toBe(201)
      const { data } = await res.json()
      expect(data.accessToken).toBeTruthy()
      expect(data).not.toHaveProperty("identityToken")
    }
  })

  it("lists nothing by email, whatever token the caller sends", async () => {
    const res = await GET(
      new Request("http://localhost/v1/public/support?email=jane@example.com", {
        headers: { Authorization: "Bearer a-pre-claimed-token" },
      }),
    )
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ items: [] })
    expect(findMany).not.toHaveBeenCalled()
  })

  it("still needs a bearer to list", async () => {
    expect((await GET(new Request("http://localhost/v1/public/support"))).status).toBe(401)
  })
})
