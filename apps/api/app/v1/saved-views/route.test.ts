import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import type { SavedViewDto } from "@workspace/ops-contracts"

import { testDatabaseUrl } from "@/lib/test-database-url"

const me = { userId: "view_a", role: "member", permissions: ["campaigns", "leads"] as string[] }
vi.mock("@/lib/api-utils", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api-utils")>("@/lib/api-utils")
  return {
    ...actual,
    requireOpsAccess: vi.fn(async () => ({ access: { ...me } })),
    requireCustomerAccess: vi.fn(async () => ({ access: { userId: me.userId } })),
  }
})

type Body = Record<string, unknown>
const url = "http://localhost/v1/saved-views"
const send = (method: string, body?: Body) => new Request(url, { method, body: body && JSON.stringify(body) })
const params = (id: number | string) => ({ params: Promise.resolve({ id: String(id) }) })
const westlands = { page: "campaigns", name: "Westlands to review", query: { market: "Westlands", status: "submitted", period: "this_month" } }

describe.skipIf(!testDatabaseUrl())("saved views", () => {
  let prisma: typeof import("@/lib/prisma").prisma
  let list: typeof import("./route")
  let one: typeof import("./[id]/route")
  let customer: typeof import("../customer/saved-views/route")
  let customerOne: typeof import("../customer/saved-views/[id]/route")
  const wipe = () => prisma.savedView.deleteMany({ where: { clerk_user_id: { startsWith: "view_" } } })
  const views = async (page = "campaigns") =>
    ((await (await list.GET(new Request(`${url}?page=${page}`))).json()) as { items: SavedViewDto[] }).items
  const create = async (body: Body = westlands) => (await (await list.POST(send("POST", body))).json()) as SavedViewDto

  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma
    list = await import("./route")
    one = await import("./[id]/route")
    customer = await import("../customer/saved-views/route")
    customerOne = await import("../customer/saved-views/[id]/route")
  })
  beforeEach(async () => {
    Object.assign(me, { userId: "view_a", role: "member", permissions: ["campaigns", "leads"] })
    await wipe()
  })
  afterAll(async () => {
    await wipe()
    await prisma.$disconnect()
  })

  it("keeps the filters as chosen, for that person and that list only", async () => {
    expect((await list.POST(send("POST", westlands))).status).toBe(201)
    expect(await views()).toMatchObject([{ name: "Westlands to review", query: westlands.query, isDefault: false }])
    expect(await views("leads")).toEqual([])
    me.userId = "view_b"
    expect(await views()).toEqual([])
  })

  it("answers 404 for someone else's view, and changes nothing", async () => {
    const view = await create()
    me.userId = "view_b"
    expect((await one.PATCH(send("PATCH", { name: "Mine" }), params(view.id))).status).toBe(404)
    expect((await one.DELETE(send("DELETE"), params(view.id))).status).toBe(404)
    // The same person's id on the customer side is somebody else.
    me.userId = "view_a"
    expect((await customerOne.DELETE(send("DELETE"), params(view.id))).status).toBe(404)
    expect((await one.DELETE(send("DELETE"), params("99999999999"))).status).toBe(404)
    expect((await views())[0]!.name).toBe("Westlands to review")
  })

  it("needs the list's permission each time, but lets you delete a view you can't open any more", async () => {
    const view = await create()
    me.permissions = ["leads"]
    expect((await list.GET(new Request(`${url}?page=campaigns`))).status).toBe(403)
    expect((await list.POST(send("POST", { ...westlands, name: "Other" }))).status).toBe(403)
    expect((await one.PATCH(send("PATCH", { name: "Other" }), params(view.id))).status).toBe(403)
    expect((await list.GET(new Request(`${url}?page=users`))).status).toBe(403)
    expect((await one.DELETE(send("DELETE"), params(view.id))).status).toBe(200)
  })

  it("refuses filters the list doesn't have", async () => {
    for (const query of [{ page: "2" }, { status: "nope" }, { orgs: "1" }]) {
      expect((await list.POST(send("POST", { ...westlands, query }))).status).toBe(400)
    }
    const view = await create()
    expect((await one.PATCH(send("PATCH", { query: { market: "Atlantis" } }), params(view.id))).status).toBe(400)
    expect((await list.GET(new Request(`${url}?page=nope`))).status).toBe(400)
  })

  it("still returns an old filter, so the screen can say which one was dropped", async () => {
    await prisma.savedView.create({
      data: { audience: "ops", clerk_user_id: "view_a", page: "campaigns", name: "Old", query: { status: "in_review", market: "CBD", bad: 3 } },
    })
    expect((await views())[0]!.query).toEqual({ status: "in_review", market: "CBD" })
    await prisma.savedView.updateMany({ where: { clerk_user_id: "view_a" }, data: { query: "broken" } })
    expect((await views())[0]!.query).toEqual({})
  })

  it("refuses a name you already use here", async () => {
    await create()
    const again = await list.POST(send("POST", { ...westlands, name: "westlands TO review" }))
    expect(again.status).toBe(409)
    const other = await create({ ...westlands, name: "Other" })
    expect((await one.PATCH(send("PATCH", { name: "Westlands to review" }), params(other.id))).status).toBe(409)
    expect((await one.PATCH(send("PATCH", { name: "OTHER" }), params(other.id))).status).toBe(200)
  })

  it("keeps one default per list, even when two are set at once", async () => {
    const [a, b] = [await create({ ...westlands, isDefault: true }), await create({ ...westlands, name: "B" })]
    const both = await Promise.all([a, b].map((v) => one.PATCH(send("PATCH", { isDefault: true }), params(v.id))))
    expect(both.map((r) => r.status)).toEqual([200, 200])
    expect((await views()).filter((v) => v.isDefault)).toHaveLength(1)
    const current = (await views()).find((v) => v.isDefault)!
    await one.PATCH(send("PATCH", { isDefault: false }), params(current.id))
    expect((await views()).filter((v) => v.isDefault)).toHaveLength(0)
  })

  it("has no default on the SOS list, so a plain link always shows every report", async () => {
    me.permissions = ["safety"]
    const sos = { page: "safety", name: "Mine", query: { status: "resolved" } }
    expect((await list.POST(send("POST", { ...sos, isDefault: true }))).status).toBe(400)
    const view = await create(sos)
    expect((await one.PATCH(send("PATCH", { isDefault: true }), params(view.id))).status).toBe(400)
    // One made a default before this rule.
    await prisma.savedView.update({ where: { id: view.id }, data: { is_default: true } })
    expect((await views("safety"))[0]!.isDefault).toBe(false)
    expect((await one.PATCH(send("PATCH", { name: "Done" }), params(view.id))).status).toBe(200)
  })

  it("says that a name can be taken by the other users list", async () => {
    me.role = "admin"
    await create({ page: "users", name: "Ann", query: { type: "drivers", search: "ann" } })
    const res = await list.POST(send("POST", { page: "users", name: "Ann", query: { type: "customers", search: "ann" } }))
    expect(res.status).toBe(409)
    expect(((await res.json()) as { error: string }).error).toMatch(/drivers and customers/i)
  })

  it("stops at 30 a list, even when several are saved at once", async () => {
    await prisma.savedView.createMany({
      data: Array.from({ length: 29 }, (_, i) => ({ audience: "ops", clerk_user_id: "view_a", page: "campaigns", name: `View ${i}`, query: {} })),
    })
    const saves = await Promise.all(["x", "y", "z"].map((name) => list.POST(send("POST", { ...westlands, name }))))
    expect(saves.map((r) => r.status).sort()).toEqual([201, 409, 409])
  })

  it("works the same for customer reports", async () => {
    const view = { page: "reports", name: "Last month", query: { range: "30d", market: "CBD" } }
    const saved = (await (await customer.POST(send("POST", view))).json()) as SavedViewDto
    expect(saved).toMatchObject({ ...view, isDefault: false })
    expect((await customer.POST(send("POST", { ...view, page: "campaigns" }))).status).toBe(400)
    expect((await customerOne.PATCH(send("PATCH", { query: { status: "x" } }), params(saved.id))).status).toBe(400)
    const mine = (await (await customer.GET(new Request(`${url}?page=reports`))).json()) as { items: SavedViewDto[] }
    expect(mine.items).toHaveLength(1)
    expect((await one.DELETE(send("DELETE"), params(saved.id))).status).toBe(404)
    expect((await customerOne.DELETE(send("DELETE"), params(saved.id))).status).toBe(200)
  })
})
