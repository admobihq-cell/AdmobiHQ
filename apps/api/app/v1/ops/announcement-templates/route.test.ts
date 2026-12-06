import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { afterAll, describe, expect, it, vi } from "vitest"

import { testDatabaseUrl } from "@/lib/test-database-url"

vi.mock("@/lib/api-utils", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api-utils")>("@/lib/api-utils")
  return {
    ...actual,
    requireOpsPermissionAccess: vi.fn(async () => ({
      access: { userId: "ops_tpl_1", email: "ops@admobihq.com" },
    })),
  }
})
vi.mock("@/lib/audit", () => ({ auditFromOpsUser: vi.fn(async () => undefined) }))

import { DELETE, PATCH } from "./[id]/route"
import { GET, POST } from "./route"

const databaseUrl = testDatabaseUrl()

describe.skipIf(!databaseUrl)("announcement templates", { timeout: 60_000 }, () => {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) })
  const key = `tpl_${Date.now()}`

  afterAll(async () => {
    await prisma.announcementTemplate.deleteMany({ where: { key: { startsWith: "tpl_" } } })
    await prisma.$disconnect()
  })

  const valid = {
    key,
    name: "Test template",
    intent: "general",
    title: "Hi {{first_name}}",
    body: "About {{org_name}}",
    email_subject: "Hello",
    email_body: "Hi {{first_name}},\n\nBye",
  }
  const json = (method: string, body: unknown) =>
    new Request("http://localhost/v1/ops/announcement-templates", { method, body: JSON.stringify(body) })
  const list = async (qs = "") =>
    (await (await GET(new Request(`http://localhost/v1/ops/announcement-templates${qs}`))).json()).items as {
      id: number
      key: string
      title: string
    }[]

  it("lists the five starter templates the migration seeded", async () => {
    const keys = (await list()).map((t) => t.key)
    for (const k of ["dormant_checkin", "short_of_funds", "rejected_repeatedly", "spend_down", "general_help"]) {
      expect(keys).toContain(k)
    }
  })

  it("creates one, stamps the editor, and rejects a duplicate key with 409", async () => {
    const created = await POST(json("POST", valid))
    expect(created.status).toBe(201)
    expect(await created.json()).toMatchObject({ key, created_by_email: "ops@admobihq.com", archived_at: null })
    expect((await list()).map((t) => t.key)).toContain(key)

    expect((await POST(json("POST", valid))).status).toBe(409)
  })

  it("edits a template, and refuses an unfilled placeholder", async () => {
    const id = (await list()).find((t) => t.key === key)!.id
    const ctx = { params: Promise.resolve({ id: String(id) }) }

    const ok = await PATCH(json("PATCH", { title: "New title" }), ctx)
    expect(ok.status).toBe(200)
    expect((await ok.json()).title).toBe("New title")

    expect((await PATCH(json("PATCH", { body: "Hi {{nope}}" }), ctx)).status).toBe(400)
  })

  it("archives instead of deleting: hidden by default, listed with includeArchived", async () => {
    const id = (await list()).find((t) => t.key === key)!.id
    const ctx = { params: Promise.resolve({ id: String(id) }) }

    expect((await DELETE(json("DELETE", {}), ctx)).status).toBe(200)
    expect((await DELETE(json("DELETE", {}), ctx)).status).toBe(200) // idempotent
    expect((await list()).map((t) => t.key)).not.toContain(key)
    expect((await list("?includeArchived=1")).map((t) => t.key)).toContain(key)
  })

  it("answers 404 for a template that does not exist", async () => {
    const res = await PATCH(json("PATCH", { title: "x" }), { params: Promise.resolve({ id: "999999999" }) })
    expect(res.status).toBe(404)
  })
})
