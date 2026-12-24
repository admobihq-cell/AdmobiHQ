import { beforeEach, describe, expect, it, vi } from "vitest"

const supportCase = {
  id: 7,
  org_id: 3,
  status: "pending",
  subject: "Top up hasn't shown",
  contact_name: "Amina",
  contact_email: "amina@example.com",
  driver_clerk_user_id: null as string | null,
  customer: { clerk_user_id: "user_amina" } as { clerk_user_id: string | null } | null,
}
const findUnique = vi.fn(async () => supportCase)
const notifyCustomerUsers = vi.fn(async (_ids: string[], _input: unknown) => {})
vi.mock("@/lib/prisma", () => ({
  prisma: {
    supportCase: { findUnique },
    $transaction: vi.fn(async (run) =>
      run({
        supportMessage: { create: vi.fn(async ({ data }) => ({ ...data, id: 1, created_at: new Date() })) },
        supportCase: { update: vi.fn() },
      }),
    ),
  },
}))
vi.mock("@/lib/api-utils", async () => ({
  jsonError: (error: string, status: number) => Response.json({ error }, { status }),
  parseId: Number,
  parseJsonBody: async (req: Request) => ({ data: await req.json() }),
  requireOpsPermissionAccess: vi.fn(async () => ({ access: { email: "ops@example.com", userId: "ops_1" } })),
}))
vi.mock("@/lib/audit", () => ({ auditFromOpsUser: vi.fn() }))
vi.mock("@/lib/email/send-email", () => ({ sendEmail: vi.fn() }))
vi.mock("@/lib/email/render-template", () => ({ renderTemplate: vi.fn(async () => "<p></p>") }))
vi.mock("@/lib/support/support", () => ({ toOpsMessage: (m: unknown) => m }))
vi.mock("@/lib/advertiser/advertiser-notify", () => ({ notifyCustomerUsers }))

const notifyDriver = vi.fn(async (_id: string, _input: unknown) => {})
vi.mock("@/lib/driver/notify-driver", () => ({ notifyDriver }))

const { POST } = await import("./route")

const reply = (body: object) =>
  POST(new Request("http://localhost/v1/support/7/messages", { method: "POST", body: JSON.stringify(body) }), {
    params: Promise.resolve({ id: "7" }),
  })

describe("ops reply notifies the advertiser", () => {
  beforeEach(() => notifyCustomerUsers.mockClear())

  it("links to the conversation without putting the reply on a lock screen", async () => {
    expect((await reply({ body: "Your payment arrived." })).status).toBe(201)
    const [ids, input] = notifyCustomerUsers.mock.calls[0]!
    expect(ids).toEqual(["user_amina"])
    expect(input).toMatchObject({ orgId: 3, type: "support_reply", href: "/settings/support/7" })
    expect(JSON.stringify(input)).not.toContain("payment arrived")
  })

  it("stays silent for internal notes and for cases with no account", async () => {
    await reply({ body: "Check the ledger first.", internal_note: true })
    findUnique.mockResolvedValueOnce({ ...supportCase, customer: null })
    await reply({ body: "Hello" })
    expect(notifyCustomerUsers).not.toHaveBeenCalled()
  })

  it("tells a driver instead when the case is theirs", async () => {
    findUnique.mockResolvedValueOnce({ ...supportCase, customer: null, driver_clerk_user_id: "user_driver" })
    await reply({ body: "It lands on Friday." })
    expect(notifyCustomerUsers).not.toHaveBeenCalled()
    const [id, input] = notifyDriver.mock.calls[0]!
    expect(id).toBe("user_driver")
    expect(input).toMatchObject({ type: "support_reply", href: "/settings/support/7" })
    expect(JSON.stringify(input)).not.toContain("Friday")
  })

  it("still succeeds when the notification fails", async () => {
    notifyCustomerUsers.mockRejectedValueOnce(new Error("down"))
    expect((await reply({ body: "Hello" })).status).toBe(201)
  })
})
